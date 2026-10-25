"""Object storage (plan X3, ADR-006): large files — imported songs, recordings, rendered videos —
never go in the database. Here they live on this machine's disk under .data/objects/<user>/<key>
behind signed, expiring URLs, the same shape as S3 presigned URLs, so an S3-compatible store can
replace it without changing clients. Keys are the file's SHA-256 (immutable, deduplicated)."""

from __future__ import annotations

import hashlib
import os
import shutil
import time
from pathlib import Path

from .db import Database

ROOT = Path(__file__).resolve().parents[2]
MAX_OBJECT = 300 * 1024 * 1024
SHA_RE_LEN = 64


class ObjectStore:
    def __init__(self, db: Database, root: str | Path | None = None):
        self.db = db
        self.root = Path(root or os.environ.get("KEYSUTRA_API_OBJECTS", ROOT / ".data" / "objects"))

    def _path(self, user: str, key: str) -> Path:
        if len(key) != SHA_RE_LEN or any(ch not in "0123456789abcdef" for ch in key):
            raise ValueError("invalid key")
        return self.root / user / key

    def put(self, user: str, key: str, data: bytes, content_type: str) -> dict:
        if len(data) > MAX_OBJECT:
            raise ValueError("object too large")
        if hashlib.sha256(data).hexdigest() != key:
            raise ValueError("content does not match its SHA-256 key")
        p = self._path(user, key)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".part")
        tmp.write_bytes(data)
        tmp.replace(p)
        with self.db.tx() as c:
            c.execute(
                "INSERT INTO objects(user_id, key, sha256, size, content_type, created_at) VALUES(?,?,?,?,?,?) "
                "ON CONFLICT(user_id, key) DO NOTHING",
                (user, key, key, len(data), content_type, time.time()),
            )
        return {"key": key, "size": len(data)}

    def get(self, user: str, key: str) -> tuple[Path, str] | None:
        with self.db.tx() as c:
            row = c.execute("SELECT content_type FROM objects WHERE user_id=? AND key=?", (user, key)).fetchone()
        p = self._path(user, key)
        if not row or not p.exists():
            return None
        return p, row["content_type"]

    def purge_user(self, user: str) -> None:
        shutil.rmtree(self.root / user, ignore_errors=True)
