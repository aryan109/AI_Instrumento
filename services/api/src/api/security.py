"""Tokens, signed object URLs and rate limits (plan X3).

Auth: a deployment uses a managed identity provider (OIDC); on this machine `POST /auth/dev-login`
issues a signed session token for an e-mail address, and only when KEYSUTRA_DEV_AUTH=1. Tokens are
HMAC-SHA256 over `user.expiry` with a secret kept in .data/secret (created on first run)."""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOKEN_TTL = 7 * 24 * 3600
URL_TTL = 15 * 60


def load_secret() -> bytes:
    env = os.environ.get("KEYSUTRA_API_SECRET")
    if env:
        return env.encode()
    path = Path(os.environ.get("KEYSUTRA_API_SECRET_FILE", ROOT / ".data" / "secret"))
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip().encode()


def _sig(secret: bytes, msg: str) -> str:
    return hmac.new(secret, msg.encode(), hashlib.sha256).hexdigest()


def make_token(secret: bytes, user: str, ttl: int = TOKEN_TTL, now: float | None = None) -> str:
    exp = int((now or time.time()) + ttl)
    body = f"{user}.{exp}"
    return f"{body}.{_sig(secret, body)}"


def check_token(secret: bytes, token: str, now: float | None = None) -> str | None:
    try:
        user, exp, sig = token.rsplit(".", 2)
    except ValueError:
        return None
    if not hmac.compare_digest(sig, _sig(secret, f"{user}.{exp}")):
        return None
    if int(exp) < (now or time.time()):
        return None
    return user


def sign_url(secret: bytes, method: str, user: str, key: str, ttl: int = URL_TTL, now: float | None = None) -> dict:
    exp = int((now or time.time()) + ttl)
    return {"exp": exp, "sig": _sig(secret, f"{method}:{user}:{key}:{exp}")}


def check_url(secret: bytes, method: str, user: str, key: str, exp: int, sig: str, now: float | None = None) -> bool:
    if exp < (now or time.time()):
        return False
    return hmac.compare_digest(sig, _sig(secret, f"{method}:{user}:{key}:{exp}"))


class RateLimiter:
    """Token bucket per (subject, group): `rate` requests per `per` seconds, bursts up to `rate`."""

    def __init__(self, limits: dict[str, tuple[int, float]], clock=time.monotonic):
        self.limits = limits
        self.clock = clock
        self.buckets: dict[tuple[str, str], tuple[float, float]] = {}
        self.lock = threading.Lock()

    def take(self, subject: str, group: str) -> float:
        """0 if allowed, else seconds to wait"""
        rate, per = self.limits.get(group, (600, 60.0))
        now = self.clock()
        with self.lock:
            tokens, last = self.buckets.get((subject, group), (float(rate), now))
            tokens = min(float(rate), tokens + (now - last) * rate / per)
            if tokens >= 1:
                self.buckets[(subject, group)] = (tokens - 1, now)
                return 0.0
            self.buckets[(subject, group)] = (tokens, now)
            return (1 - tokens) * per / rate
