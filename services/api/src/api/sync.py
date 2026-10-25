"""Offline-first sync rules (plan X4, ADR-005), over the database. Mirrors the reference server in
packages/sync/src/memory-server.ts exactly; tests/test_sync.py runs the same scenarios.

  append / immutable  write-once; a second write of the same id is a duplicate
  fields              last writer wins per field, by hybrid-logical-clock stamp
  versioned           accepted only if based on the current revision (or on our own last op);
                      otherwise a conflict carrying the server's version: never a silent overwrite
Each op id is applied once per user, so a retried request after a lost reply is harmless.
Order is the server's own sequence number, so device clocks never decide it."""

from __future__ import annotations

import sqlite3

from .db import Database, dumps, loads

POLICIES = {
    "attempt": "append",
    "event": "append",
    "song": "immutable",
    "settings": "fields",
    "position": "fields",
    "lesson": "versioned",
    "arrangement": "versioned",
    "sectionEdits": "versioned",
    "lyrics": "versioned",
    "analysisReview": "versioned",
    "mediaEdits": "versioned",
}


class SyncError(ValueError):
    pass


def _next_seq(c: sqlite3.Connection, user: str) -> int:
    row = c.execute("SELECT seq FROM counters WHERE user_id=?", (user,)).fetchone()
    seq = (row["seq"] if row else 0) + 1
    c.execute("INSERT INTO counters(user_id, seq) VALUES(?, ?) ON CONFLICT(user_id) DO UPDATE SET seq=excluded.seq", (user, seq))
    return seq


def _doc(row: sqlite3.Row) -> dict:
    d = {"kind": row["kind"], "id": row["id"], "rev": row["rev"], "seq": row["seq"]}
    if row["data"] is not None:
        d["data"] = loads(row["data"])
    if row["deleted"]:
        d["deleted"] = True
    if row["fields"] is not None:
        d["fields"] = loads(row["fields"])
    if row["last_op"] is not None:
        d["lastOp"] = row["last_op"]
    return d


def _apply_one(c: sqlite3.Connection, user: str, op: dict) -> dict:
    kind, oid, op_id = op["kind"], op["id"], op["opId"]
    policy = POLICIES.get(kind)
    if policy is None:
        raise SyncError(f"unknown kind {kind!r}")
    cur = c.execute("SELECT * FROM docs WHERE user_id=? AND kind=? AND id=?", (user, kind, oid)).fetchone()
    if policy in ("append", "immutable"):
        if cur:
            return {"opId": op_id, "status": "duplicate", "rev": cur["rev"]}
        seq = _next_seq(c, user)
        c.execute("INSERT INTO docs(user_id, kind, id, rev, seq, data) VALUES(?,?,?,?,?,?)", (user, kind, oid, 1, seq, dumps(op.get("data"))))
        return {"opId": op_id, "status": "accepted", "rev": 1}
    if policy == "fields":
        fields = dict(loads(cur["fields"]) if cur and cur["fields"] else {})
        changed = cur is None
        for f, v in (op.get("fields") or {}).items():
            if f not in fields or v["hlc"] > fields[f]["hlc"]:
                fields[f] = v
                changed = True
        if not changed:
            return {"opId": op_id, "status": "accepted", "rev": cur["rev"]}
        seq = _next_seq(c, user)
        rev = (cur["rev"] if cur else 0) + 1
        c.execute(
            "INSERT INTO docs(user_id, kind, id, rev, seq, fields) VALUES(?,?,?,?,?,?) "
            "ON CONFLICT(user_id, kind, id) DO UPDATE SET rev=excluded.rev, seq=excluded.seq, fields=excluded.fields",
            (user, kind, oid, rev, seq, dumps(fields)),
        )
        return {"opId": op_id, "status": "accepted", "rev": rev}
    # versioned
    cur_rev = cur["rev"] if cur else 0
    follows_own = bool(op.get("baseOp")) and cur is not None and cur["last_op"] == op.get("baseOp")
    if (op.get("baseRev") or 0) != cur_rev and not follows_own:
        server = _doc(cur) if cur else {"kind": kind, "id": oid, "rev": 0, "seq": 0, "deleted": True}
        return {"opId": op_id, "status": "conflict", "server": server}
    seq = _next_seq(c, user)
    deleted = bool(op.get("deleted"))
    data = None if deleted else op.get("data")
    c.execute(
        "INSERT INTO docs(user_id, kind, id, rev, seq, data, deleted, last_op) VALUES(?,?,?,?,?,?,?,?) "
        "ON CONFLICT(user_id, kind, id) DO UPDATE SET rev=excluded.rev, seq=excluded.seq, data=excluded.data, deleted=excluded.deleted, last_op=excluded.last_op",
        (user, kind, oid, cur_rev + 1, seq, dumps(data), int(deleted), op_id),
    )
    return {"opId": op_id, "status": "accepted", "rev": cur_rev + 1}


def push(db: Database, user: str, ops: list[dict]) -> list[dict]:
    out = []
    with db.tx() as c:
        for op in ops:
            prev = c.execute("SELECT result FROM ops WHERE user_id=? AND op_id=?", (user, op["opId"])).fetchone()
            if prev:
                r = loads(prev["result"])
                out.append(r if r["status"] == "conflict" else {"opId": op["opId"], "status": "duplicate", "rev": r["rev"]})
                continue
            r = _apply_one(c, user, op)
            c.execute("INSERT INTO ops(user_id, op_id, result) VALUES(?,?,?)", (user, op["opId"], dumps(r)))
            out.append(r)
    return out


def pull(db: Database, user: str, cursor: int, limit: int) -> dict:
    limit = max(1, min(500, limit))
    with db.tx() as c:
        rows = c.execute("SELECT * FROM docs WHERE user_id=? AND seq>? ORDER BY seq LIMIT ?", (user, cursor, limit + 1)).fetchall()
    changes = [_doc(r) for r in rows[:limit]]
    return {"changes": changes, "cursor": changes[-1]["seq"] if changes else cursor, "more": len(rows) > limit}
