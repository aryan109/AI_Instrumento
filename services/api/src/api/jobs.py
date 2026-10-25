"""Export job queue (plan X3, ADR-006): a request to render a video becomes a durable job; a worker
claims the oldest one, runs the exporter, stores the MP4 in the object store and records the
result. A job that fails is retried (3 attempts); one stuck running past its timeout goes back to
the queue. On this machine the worker is a thread in the API process (KEYSUTRA_EXPORT_WORKER=1)."""

from __future__ import annotations

import os
import subprocess
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Callable

from .db import Database, dumps, loads
from .objects import ObjectStore

MAX_ATTEMPTS = 3
JOB_TIMEOUT = 30 * 60
ROOT = Path(__file__).resolve().parents[4]

Runner = Callable[[dict, str], str]
"""(params, user) -> object key of the result"""


def enqueue(db: Database, user: str, kind: str, params: dict) -> dict:
    job = {"id": uuid.uuid4().hex[:16], "status": "queued", "kind": kind}
    with db.tx() as c:
        c.execute("INSERT INTO jobs(id, user_id, kind, status, params, created_at) VALUES(?,?,?,?,?,?)", (job["id"], user, kind, "queued", dumps(params), time.time()))
    return job


def get(db: Database, user: str, job_id: str) -> dict | None:
    with db.tx() as c:
        r = c.execute("SELECT * FROM jobs WHERE id=? AND user_id=?", (job_id, user)).fetchone()
    if not r:
        return None
    return {"id": r["id"], "kind": r["kind"], "status": r["status"], "attempts": r["attempts"], "result": loads(r["result"]), "error": r["error"]}


def reap(db: Database, now: float | None = None, timeout: float = JOB_TIMEOUT) -> int:
    """jobs running too long go back to the queue (or fail after the last attempt)"""
    t = now or time.time()
    with db.tx() as c:
        stuck = c.execute("SELECT id, attempts FROM jobs WHERE status='running' AND started_at < ?", (t - timeout,)).fetchall()
        for r in stuck:
            if r["attempts"] >= MAX_ATTEMPTS:
                c.execute("UPDATE jobs SET status='failed', error='timed out', finished_at=? WHERE id=?", (t, r["id"]))
            else:
                c.execute("UPDATE jobs SET status='queued' WHERE id=?", (r["id"],))
    return len(stuck)


def run_once(db: Database, runner: Runner, now: float | None = None) -> str | None:
    """claim the oldest queued job and run it; returns its id (None when the queue is empty)"""
    t = now or time.time()
    with db.tx() as c:
        r = c.execute("SELECT * FROM jobs WHERE status='queued' ORDER BY created_at LIMIT 1").fetchone()
        if not r:
            return None
        c.execute("UPDATE jobs SET status='running', started_at=?, attempts=attempts+1 WHERE id=?", (t, r["id"]))
    try:
        key = runner(loads(r["params"]), r["user_id"])
        with db.tx() as c:
            c.execute("UPDATE jobs SET status='done', result=?, finished_at=? WHERE id=?", (dumps({"key": key}), time.time(), r["id"]))
    except Exception as e:  # noqa: BLE001 — any runner failure is recorded, never crashes the worker
        with db.tx() as c:
            attempts = c.execute("SELECT attempts FROM jobs WHERE id=?", (r["id"],)).fetchone()["attempts"]
            status = "failed" if attempts >= MAX_ATTEMPTS else "queued"
            c.execute("UPDATE jobs SET status=?, error=?, finished_at=? WHERE id=?", (status, str(e)[:500], time.time(), r["id"]))
    return r["id"]


def exporter_runner(store: ObjectStore) -> Runner:
    """the real worker: render the stored MIDI file with services/exporter, store the MP4"""

    def run(params: dict, user: str) -> str:
        src = store.get(user, params["sourceKey"])
        if not src:
            raise ValueError("source file not found")
        with tempfile.TemporaryDirectory() as d:
            midi = Path(d) / "song.mid"
            midi.write_bytes(src[0].read_bytes())
            out = Path(d) / "out.mp4"
            args = ["node", str(ROOT / "services" / "exporter" / "src" / "export.mjs"), "--file", str(midi), "--out", str(out)]
            for k in ("res", "fps", "view", "theme", "aspect", "mode", "framing", "seconds"):
                if k in params:
                    args += [f"--{k}", str(params[k])]
            subprocess.run(args, cwd=ROOT, check=True, timeout=JOB_TIMEOUT, capture_output=True)
            data = out.read_bytes()
        import hashlib

        key = hashlib.sha256(data).hexdigest()
        store.put(user, key, data, "video/mp4")
        return key

    return run


def start_worker(db: Database, runner: Runner, stop: threading.Event, poll: float = 2.0) -> threading.Thread:
    def loop():
        while not stop.is_set():
            reap(db)
            if run_once(db, runner) is None:
                stop.wait(poll)

    t = threading.Thread(target=loop, name="export-worker", daemon=True)
    t.start()
    return t


def worker_enabled() -> bool:
    return os.environ.get("KEYSUTRA_EXPORT_WORKER") == "1"
