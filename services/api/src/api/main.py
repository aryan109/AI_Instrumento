"""KeySutra API (plan X3): accounts, offline-first sync (X4), media objects and export jobs.
Runs on this machine:  uv run --project services/api uvicorn api.main:app --port 8100

Sync is opt-in in the app (X7): nothing reaches this service unless the learner turns it on."""

from __future__ import annotations

import hashlib
import os
import threading
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from . import jobs as jobq
from . import sync as syncer
from .db import Database, default_db
from .objects import MAX_OBJECT, ObjectStore
from .security import RateLimiter, check_token, check_url, load_secret, make_token, sign_url

LIMITS = {"auth": (10, 60.0), "sync": (240, 60.0), "objects": (60, 60.0), "exports": (6, 60.0), "default": (600, 60.0)}


# request bodies (module level, so FastAPI can resolve them)


class DevLogin(BaseModel):
    email: str = Field(min_length=3, max_length=200, pattern=r"^[^@\s]+@[^@\s]+$")


class PushBody(BaseModel):
    ops: list[dict] = Field(max_length=500)


class Presign(BaseModel):
    method: str = Field(pattern="^(PUT|GET)$")
    key: str = Field(pattern="^[0-9a-f]{64}$")
    size: int | None = Field(default=None, ge=1, le=MAX_OBJECT)
    contentType: str | None = Field(default=None, max_length=100)


class ExportBody(BaseModel):
    sourceKey: str = Field(pattern="^[0-9a-f]{64}$")
    options: dict = Field(default_factory=dict)


class State:
    def __init__(self, db: Database | None = None, secret: bytes | None = None, limits=None, object_root=None):
        self.db = db or default_db()
        self.secret = secret or load_secret()
        self.objects = ObjectStore(self.db, object_root)
        self.limiter = RateLimiter(limits or LIMITS)
        self.stop = threading.Event()


def create_app(state: State | None = None) -> FastAPI:
    st = state or State()

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        if jobq.worker_enabled():
            jobq.start_worker(st.db, jobq.exporter_runner(st.objects), st.stop)
        yield
        st.stop.set()

    app = FastAPI(title="KeySutra API", version="0.1.0", lifespan=lifespan)
    app.state.keysutra = st
    origins = ["http://localhost:3000", "http://127.0.0.1:3000", *[o.strip() for o in os.environ.get("KEYSUTRA_API_ORIGINS", "").split(",") if o.strip()]]
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])

    def limit(group: str):
        def dep(request: Request):
            subject = request.headers.get("authorization", "") or (request.client.host if request.client else "?")
            wait = st.limiter.take(subject[-80:], group)
            if wait > 0:
                raise HTTPException(429, "too many requests", headers={"Retry-After": str(max(1, int(wait + 0.999)))})

        return dep

    def user(request: Request) -> str:
        auth = request.headers.get("authorization", "")
        uid = check_token(st.secret, auth[7:]) if auth.lower().startswith("bearer ") else None
        if not uid:
            raise HTTPException(401, "sign in first")
        with st.db.tx() as c:
            if not c.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
                raise HTTPException(401, "this account no longer exists")
        return uid

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "devAuth": os.environ.get("KEYSUTRA_DEV_AUTH") == "1"}

    # ------------------------------------------------------------ accounts


    @app.post("/auth/dev-login", dependencies=[Depends(limit("auth"))])
    def dev_login(body: DevLogin) -> dict:
        if os.environ.get("KEYSUTRA_DEV_AUTH") != "1":
            raise HTTPException(403, "dev sign-in is off; a deployment uses its identity provider")
        email = body.email.strip().lower()
        with st.db.tx() as c:
            row = c.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone()
            uid = row["id"] if row else uuid.uuid4().hex[:16]
            if not row:
                c.execute("INSERT INTO users(id, email, created_at) VALUES(?,?,?)", (uid, email, time.time()))
        return {"token": make_token(st.secret, uid), "userId": uid}

    @app.get("/me", dependencies=[Depends(limit("default"))])
    def me(uid: str = Depends(user)) -> dict:
        with st.db.tx() as c:
            u = c.execute("SELECT email, created_at FROM users WHERE id=?", (uid,)).fetchone()
            n = c.execute("SELECT COUNT(*) AS n FROM docs WHERE user_id=?", (uid,)).fetchone()["n"]
            o = c.execute("SELECT COUNT(*) AS n, COALESCE(SUM(size),0) AS b FROM objects WHERE user_id=?", (uid,)).fetchone()
        return {"userId": uid, "email": u["email"], "createdAt": u["created_at"], "documents": n, "objects": o["n"], "bytes": o["b"]}

    @app.delete("/me", dependencies=[Depends(limit("default"))])
    def delete_me(uid: str = Depends(user)) -> dict:
        """X7: deleting the account deletes every row and every stored file"""
        with st.db.tx() as c:
            for table in ("docs", "ops", "counters", "objects", "jobs"):
                c.execute(f"DELETE FROM {table} WHERE user_id=?", (uid,))
            c.execute("DELETE FROM users WHERE id=?", (uid,))
        st.objects.purge_user(uid)
        return {"deleted": True}

    # ------------------------------------------------------------ sync


    @app.post("/sync/push", dependencies=[Depends(limit("sync"))])
    def push(body: PushBody, uid: str = Depends(user)) -> dict:
        for op in body.ops:
            if not isinstance(op.get("opId"), str) or op.get("kind") not in syncer.POLICIES or not isinstance(op.get("id"), str):
                raise HTTPException(422, "each op needs opId, a known kind and an id")
            if op["kind"] == "lesson" and not op.get("deleted") and not (isinstance(op.get("data"), dict) and op["data"].get("kind") == "keysutra-lesson"):
                raise HTTPException(422, "a lesson document must be a lesson package")
        try:
            return {"results": syncer.push(st.db, uid, body.ops)}
        except syncer.SyncError as e:
            raise HTTPException(422, str(e)) from e

    @app.get("/sync/pull", dependencies=[Depends(limit("sync"))])
    def pull(cursor: int = Query(0, ge=0), limit_: int = Query(200, alias="limit", ge=1, le=500), uid: str = Depends(user)) -> dict:
        return syncer.pull(st.db, uid, cursor, limit_)

    # ------------------------------------------------------------ objects (signed URLs)


    @app.post("/objects/presign", dependencies=[Depends(limit("objects"))])
    def presign(body: Presign, uid: str = Depends(user)) -> dict:
        if body.method == "GET" and not st.objects.get(uid, body.key):
            raise HTTPException(404, "no such object")
        s = sign_url(st.secret, body.method, uid, body.key)
        return {"url": f"/objects/{uid}/{body.key}?exp={s['exp']}&sig={s['sig']}", "method": body.method, "expires": s["exp"]}

    @app.put("/objects/{owner}/{key}")
    async def put_object(owner: str, key: str, request: Request, exp: int = Query(...), sig: str = Query(...)) -> dict:
        if not check_url(st.secret, "PUT", owner, key, exp, sig):
            raise HTTPException(403, "this upload link is invalid or has expired")
        data = await request.body()
        try:
            return st.objects.put(owner, key, data, request.headers.get("content-type", "application/octet-stream"))
        except ValueError as e:
            raise HTTPException(422, str(e)) from e

    @app.get("/objects/{owner}/{key}")
    def get_object(owner: str, key: str, exp: int = Query(...), sig: str = Query(...)):
        if not check_url(st.secret, "GET", owner, key, exp, sig):
            raise HTTPException(403, "this download link is invalid or has expired")
        try:
            found = st.objects.get(owner, key)
        except ValueError as e:
            raise HTTPException(422, str(e)) from e
        if not found:
            raise HTTPException(404, "no such object")
        return FileResponse(found[0], media_type=found[1])

    # ------------------------------------------------------------ export jobs


    @app.post("/exports", status_code=202, dependencies=[Depends(limit("exports"))])
    def create_export(body: ExportBody, uid: str = Depends(user)) -> dict:
        if not st.objects.get(uid, body.sourceKey):
            raise HTTPException(404, "upload the song first")
        allowed = {k: v for k, v in body.options.items() if k in ("res", "fps", "view", "theme", "aspect", "mode", "framing", "seconds")}
        return jobq.enqueue(st.db, uid, "export", {"sourceKey": body.sourceKey, **allowed})

    @app.get("/exports/{job_id}", dependencies=[Depends(limit("default"))])
    def get_export(job_id: str, uid: str = Depends(user)) -> dict:
        j = jobq.get(st.db, uid, job_id)
        if not j:
            raise HTTPException(404, "no such job")
        return j

    @app.exception_handler(HTTPException)
    async def http_error(_req: Request, exc: HTTPException):
        return JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=getattr(exc, "headers", None))

    return app


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


app = create_app()
