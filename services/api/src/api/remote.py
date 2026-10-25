"""Remote job runner (plan X5): workers on other machines — the DGX Spark, or any computer — take
analysis / transcription jobs from the API over HTTP.

  - a worker proves itself with a worker token (``KEYSUTRA_WORKER_TOKENS="name:secret,…"``),
    separate from user accounts; in production the connection runs inside an authenticated
    tunnel (WireGuard / Tailscale / SSH), this token is the second lock
  - it claims a job for a *lease* and must renew it with heartbeats; a worker that dies stops
    renewing, the lease runs out and the job goes back to the queue (or fails after 3 attempts)
  - every job carries limits (seconds, source size); renewals never stretch a job past its limit
  - fallback: when no healthy remote worker can take a job, or it has waited too long, the API's
    own worker (the cloud worker) runs it instead

Pure functions over the database, so the HTTP layer (main.py) and the tests share them.
"""

from __future__ import annotations

import hmac
import os
import time

from .db import Database, dumps, loads

MAX_ATTEMPTS = 3
KINDS = {"analysis", "transcription"}
DEFAULT_LIMITS = {"analysis": {"maxSeconds": 180, "maxSourceBytes": 4 << 20}, "transcription": {"maxSeconds": 1800, "maxSourceBytes": 200 << 20}}


def lease_seconds() -> float:
    return float(os.environ.get("KEYSUTRA_JOB_LEASE", "30"))


def healthy_seconds() -> float:
    return float(os.environ.get("KEYSUTRA_WORKER_HEALTHY", "15"))


def fallback_after() -> float:
    return float(os.environ.get("KEYSUTRA_FALLBACK_AFTER", "20"))


def worker_tokens() -> dict[str, str]:
    out = {}
    for item in os.environ.get("KEYSUTRA_WORKER_TOKENS", "").split(","):
        if ":" in item:
            name, secret = item.split(":", 1)
            if name.strip() and len(secret.strip()) >= 16:
                out[name.strip()] = secret.strip()
    return out


def check_worker(name: str, secret: str) -> bool:
    want = worker_tokens().get(name)
    return bool(want) and hmac.compare_digest(want.encode(), secret.encode())


def migrate(db: Database) -> None:
    """add the X5 columns to an older jobs table, and the workers table"""
    with db.tx() as c:
        cols = {r["name"] for r in c.execute("PRAGMA table_info(jobs)").fetchall()}
        for col, decl in (("target", "TEXT NOT NULL DEFAULT 'any'"), ("worker_id", "TEXT"), ("lease_until", "REAL"), ("limits", "TEXT"), ("queued_at", "REAL")):
            if col not in cols:
                c.execute(f"ALTER TABLE jobs ADD COLUMN {col} {decl}")
        c.execute("CREATE TABLE IF NOT EXISTS workers (id TEXT PRIMARY KEY, kinds TEXT NOT NULL, info TEXT, last_seen REAL NOT NULL)")


def enqueue(db: Database, user: str, kind: str, params: dict, target: str = "remote", limits: dict | None = None) -> dict:
    import uuid

    if kind not in KINDS:
        raise ValueError(f"unknown job kind {kind}")
    job_id = uuid.uuid4().hex[:16]
    now = time.time()
    with db.tx() as c:
        c.execute(
            "INSERT INTO jobs(id, user_id, kind, status, params, created_at, queued_at, target, limits) VALUES(?,?,?,?,?,?,?,?,?)",
            (job_id, user, kind, "queued", dumps(params), now, now, target, dumps({**DEFAULT_LIMITS[kind], **(limits or {})})),
        )
    return {"id": job_id, "status": "queued", "kind": kind}


def heartbeat_worker(db: Database, worker: str, kinds: list[str], info: dict | None = None, now: float | None = None) -> None:
    t = now or time.time()
    with db.tx() as c:
        c.execute(
            "INSERT INTO workers(id, kinds, info, last_seen) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET kinds=excluded.kinds, info=excluded.info, last_seen=excluded.last_seen",
            (worker, dumps(sorted(set(kinds) & KINDS)), dumps(info or {}), t),
        )


def workers(db: Database, now: float | None = None) -> list[dict]:
    t = now or time.time()
    with db.tx() as c:
        rows = c.execute("SELECT * FROM workers ORDER BY id").fetchall()
    return [{"id": r["id"], "kinds": loads(r["kinds"]), "info": loads(r["info"]), "lastSeen": r["last_seen"], "healthy": t - r["last_seen"] < healthy_seconds()} for r in rows]


def _healthy_for(c, kind: str, t: float) -> bool:
    for r in c.execute("SELECT kinds FROM workers WHERE last_seen > ?", (t - healthy_seconds(),)).fetchall():
        if kind in loads(r["kinds"]):
            return True
    return False


def claim(db: Database, worker: str, kinds: list[str], local: bool = False, now: float | None = None) -> dict | None:
    """the oldest job this worker may run, leased to it; `local` = the API's own fallback worker"""
    t = now or time.time()
    with db.tx() as c:
        rows = c.execute(
            f"SELECT * FROM jobs WHERE status='queued' AND kind IN ({','.join('?' * len(kinds))}) ORDER BY created_at",
            list(kinds),
        ).fetchall() if kinds else []
        for r in rows:
            if local and r["target"] == "remote":
                waited = t - (r["queued_at"] or r["created_at"])
                # the cloud worker steps in when no remote worker can take it, or it has waited too long
                if _healthy_for(c, r["kind"], t) and waited < fallback_after():
                    continue
            lease = t + lease_seconds()
            c.execute(
                "UPDATE jobs SET status='running', worker_id=?, started_at=?, lease_until=?, attempts=attempts+1 WHERE id=? AND status='queued'",
                (worker, t, lease, r["id"]),
            )
            return {"id": r["id"], "kind": r["kind"], "userId": r["user_id"], "params": loads(r["params"]), "limits": loads(r["limits"]) or {}, "attempt": r["attempts"] + 1, "leaseUntil": lease}
    return None


def _owned(c, job_id: str, worker: str):
    r = c.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()
    if not r or r["status"] != "running" or r["worker_id"] != worker:
        return None
    return r


def renew(db: Database, job_id: str, worker: str, now: float | None = None) -> float | None:
    """extend the lease (never past the job's time limit); None = the lease was lost"""
    t = now or time.time()
    with db.tx() as c:
        r = _owned(c, job_id, worker)
        if not r:
            return None
        limit = (loads(r["limits"]) or {}).get("maxSeconds", 1800)
        lease = min(t + lease_seconds(), r["started_at"] + limit)
        if lease <= t:
            return None
        c.execute("UPDATE jobs SET lease_until=? WHERE id=?", (lease, job_id))
        return lease


def complete(db: Database, job_id: str, worker: str, result: dict) -> bool:
    with db.tx() as c:
        if not _owned(c, job_id, worker):
            return False
        c.execute("UPDATE jobs SET status='done', result=?, error=NULL, finished_at=?, lease_until=NULL WHERE id=?", (dumps(result), time.time(), job_id))
        return True


def fail(db: Database, job_id: str, worker: str, error: str, retry: bool = True) -> bool:
    with db.tx() as c:
        r = _owned(c, job_id, worker)
        if not r:
            return False
        final = not retry or r["attempts"] >= MAX_ATTEMPTS
        c.execute(
            "UPDATE jobs SET status=?, error=?, worker_id=NULL, lease_until=NULL, finished_at=?, queued_at=? WHERE id=?",
            ("failed" if final else "queued", error[:500], time.time() if final else None, time.time(), job_id),
        )
        return True


def reap(db: Database, now: float | None = None) -> int:
    """leases that ran out (a dead or stuck worker) and jobs over their time limit"""
    t = now or time.time()
    n = 0
    with db.tx() as c:
        for r in c.execute("SELECT * FROM jobs WHERE status='running' AND lease_until IS NOT NULL").fetchall():
            limit = (loads(r["limits"]) or {}).get("maxSeconds", 1800)
            over = t > r["started_at"] + limit
            if r["lease_until"] > t and not over:
                continue
            n += 1
            if over or r["attempts"] >= MAX_ATTEMPTS:
                c.execute("UPDATE jobs SET status='failed', error=?, finished_at=?, lease_until=NULL WHERE id=?", ("over the time limit" if over else "the worker stopped responding", t, r["id"]))
            else:
                c.execute("UPDATE jobs SET status='queued', worker_id=NULL, lease_until=NULL, queued_at=?, error='the worker stopped responding; retrying' WHERE id=?", (t, r["id"]))
    return n


def get(db: Database, user: str, job_id: str) -> dict | None:
    with db.tx() as c:
        r = c.execute("SELECT * FROM jobs WHERE id=? AND user_id=?", (job_id, user)).fetchone()
    if not r:
        return None
    return {"id": r["id"], "kind": r["kind"], "status": r["status"], "attempts": r["attempts"], "worker": r["worker_id"], "result": loads(r["result"]), "error": r["error"]}
