"""API tests (plan X3/X4/X7): auth and authorization, the sync rules (same scenarios as the TS
reference server), the shared contract, rate limits, signed object URLs, export jobs, and
account deletion purging everything."""

import hashlib
import json
import time
from pathlib import Path

import jsonschema
import pytest
from fastapi.testclient import TestClient

from api import jobs as jobq
from api.db import Database
from api.main import State, create_app
from api.security import check_token, make_token

ROOT = Path(__file__).resolve().parents[3]
CONTRACT = ROOT / "packages" / "sync" / "contract"
schema = lambda name: json.loads((CONTRACT / f"{name}.schema.json").read_text(encoding="utf-8"))  # noqa: E731


@pytest.fixture
def st(tmp_path, monkeypatch):
    monkeypatch.setenv("KEYSUTRA_DEV_AUTH", "1")
    return State(db=Database(tmp_path / "t.db"), secret=b"test-secret", object_root=tmp_path / "objects")


@pytest.fixture
def client(st):
    return TestClient(create_app(st))


def login(client, email="a@example.com"):
    r = client.post("/auth/dev-login", json={"email": email})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}, r.json()["userId"]


def push(client, h, ops):
    r = client.post("/sync/push", json={"ops": ops}, headers=h)
    assert r.status_code == 200, r.text
    jsonschema.validate(r.json(), schema("push-response"))
    return r.json()["results"]


def pull(client, h, cursor=0, limit=200):
    r = client.get(f"/sync/pull?cursor={cursor}&limit={limit}", headers=h)
    assert r.status_code == 200, r.text
    jsonschema.validate(r.json(), schema("pull-response"))
    return r.json()


LESSON = {
    "kind": "keysutra-lesson", "version": 1, "id": "L1", "title": "Anthem", "author": "", "createdAt": 1, "updatedAt": 1,
    "source": {"kind": "example", "name": "jan gan man_piano_lead.mid"}, "selection": "lead", "hands": "R", "difficulty": "beginner",
    "steps": [{"startNoteId": 0, "title": "", "instructions": ""}],
    "mastery": {"minAccuracy": 0.95, "minTiming": 0.9, "passesToMaster": 3, "criticalMissesAllowed": 0},
    "schedule": {"plan": "single", "joinPrevious": True}, "tempo": {"start": 0.6, "target": 1}, "provenance": "userEdit",
}  # fmt: skip


# ------------------------------------------------------------------ auth


def test_dev_login_only_when_enabled(st, monkeypatch):
    c = TestClient(create_app(st))
    monkeypatch.setenv("KEYSUTRA_DEV_AUTH", "0")
    assert c.post("/auth/dev-login", json={"email": "a@example.com"}).status_code == 403
    monkeypatch.setenv("KEYSUTRA_DEV_AUTH", "1")
    h, uid = login(c)
    assert c.get("/me", headers=h).json()["email"] == "a@example.com"
    assert login(c)[1] == uid  # same e-mail, same account


def test_tokens_are_signed_and_expire():
    t = make_token(b"s", "u1", ttl=10, now=1000)
    assert check_token(b"s", t, now=1005) == "u1"
    assert check_token(b"s", t, now=1011) is None  # expired
    assert check_token(b"other", t, now=1005) is None  # wrong key
    assert check_token(b"s", t.replace("u1", "u2"), now=1005) is None  # tampered


def test_requests_need_a_valid_token(client):
    assert client.get("/sync/pull").status_code == 401
    assert client.get("/sync/pull", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_users_only_see_their_own_data(client):
    ha, _ = login(client, "a@example.com")
    hb, _ = login(client, "b@example.com")
    push(client, ha, [{"opId": "a.1", "kind": "attempt", "id": "x", "data": {"acc": 1}}])
    assert pull(client, hb)["changes"] == []
    assert len(pull(client, ha)["changes"]) == 1
    data = b"secret recording"
    key = hashlib.sha256(data).hexdigest()
    url = client.post("/objects/presign", json={"method": "PUT", "key": key, "size": len(data)}, headers=ha).json()["url"]
    assert client.put(url, content=data).status_code == 200
    # B cannot get a link to A's object, nor reuse A's link under B's name
    assert client.post("/objects/presign", json={"method": "GET", "key": key}, headers=hb).status_code == 404
    a_get = client.post("/objects/presign", json={"method": "GET", "key": key}, headers=ha).json()["url"]
    _, uid_b = login(client, "b@example.com")
    forged = a_get.replace(a_get.split("/")[2], uid_b)
    assert client.get(forged).status_code == 403


# ------------------------------------------------------------------ sync rules


def test_sync_rules_match_the_reference_server(client):
    h, _ = login(client)
    # append: write-once, duplicates are harmless
    assert push(client, h, [{"opId": "1", "kind": "attempt", "id": "a", "data": 1}])[0]["status"] == "accepted"
    assert push(client, h, [{"opId": "2", "kind": "attempt", "id": "a", "data": 1}])[0]["status"] == "duplicate"
    # the same op id twice (a lost reply) is applied once
    assert push(client, h, [{"opId": "1", "kind": "attempt", "id": "a", "data": 1}])[0]["status"] == "duplicate"
    # fields: last writer per field by clock stamp
    push(client, h, [{"opId": "3", "kind": "settings", "id": "prefs", "fields": {"view": {"v": "topdown", "hlc": "000000000002000-00000-A"}, "tempo": {"v": 0.8, "hlc": "000000000002000-00000-A"}}}])
    push(client, h, [{"opId": "4", "kind": "settings", "id": "prefs", "fields": {"view": {"v": "classic", "hlc": "000000000001000-00000-B"}, "tempo": {"v": 0.6, "hlc": "000000000003000-00000-B"}}}])
    prefs = next(d for d in pull(client, h)["changes"] if d["kind"] == "settings")
    assert {k: v["v"] for k, v in prefs["fields"].items()} == {"view": "topdown", "tempo": 0.6}
    # versioned: based on the current revision, or a conflict carrying the server's version
    assert push(client, h, [{"opId": "5", "kind": "lesson", "id": "L1", "baseRev": 0, "data": LESSON}])[0] == {"opId": "5", "status": "accepted", "rev": 1}
    r = push(client, h, [{"opId": "6", "kind": "lesson", "id": "L1", "baseRev": 0, "data": {**LESSON, "title": "other"}}])[0]
    assert r["status"] == "conflict" and r["server"]["rev"] == 1 and r["server"]["data"]["title"] == "Anthem"
    # a write that follows our own in-flight op is accepted even if its baseRev is stale
    assert push(client, h, [{"opId": "7", "kind": "lesson", "id": "L1", "baseRev": 0, "baseOp": "5", "data": {**LESSON, "title": "v2"}}])[0]["status"] == "accepted"
    jsonschema.validate(LESSON, schema("lesson"))


def test_pull_pages_through_changes_in_server_order(client):
    h, _ = login(client)
    push(client, h, [{"opId": f"o{i}", "kind": "attempt", "id": f"a{i}", "data": i} for i in range(7)])
    page1 = pull(client, h, 0, 5)
    assert len(page1["changes"]) == 5 and page1["more"] is True
    page2 = pull(client, h, page1["cursor"], 5)
    assert len(page2["changes"]) == 2 and page2["more"] is False
    assert [d["id"] for d in page1["changes"] + page2["changes"]] == [f"a{i}" for i in range(7)]


def test_bad_ops_are_refused(client):
    h, _ = login(client)
    assert client.post("/sync/push", json={"ops": [{"opId": "1", "kind": "nope", "id": "x"}]}, headers=h).status_code == 422
    assert client.post("/sync/push", json={"ops": [{"opId": "1", "kind": "lesson", "id": "x", "data": {"title": "not a lesson"}}]}, headers=h).status_code == 422


# ------------------------------------------------------------------ limits, objects, jobs


def test_rate_limits(st):
    c = TestClient(create_app(st))
    codes = [c.post("/auth/dev-login", json={"email": f"u{i}@example.com"}).status_code for i in range(12)]
    assert codes[:10] == [200] * 10 and codes[10] == 429
    r = c.post("/auth/dev-login", json={"email": "x@example.com"})
    assert r.status_code == 429 and int(r.headers["Retry-After"]) >= 1


def test_signed_object_urls(client):
    h, _ = login(client)
    data = b"MThd fake midi"
    key = hashlib.sha256(data).hexdigest()
    up = client.post("/objects/presign", json={"method": "PUT", "key": key, "size": len(data)}, headers=h).json()["url"]
    assert client.put(up, content=b"something else").status_code == 422  # content must match its key
    assert client.put(up.replace("sig=", "sig=0"), content=data).status_code == 403  # tampered
    assert client.put(up, content=data, headers={"content-type": "audio/midi"}).status_code == 200
    down = client.post("/objects/presign", json={"method": "GET", "key": key}, headers=h).json()["url"]
    got = client.get(down)
    assert got.status_code == 200 and got.content == data and got.headers["content-type"].startswith("audio/midi")
    expired = down.split("?")[0] + "?exp=1&sig=" + down.split("sig=")[1]
    assert client.get(expired).status_code == 403


def test_export_jobs_queue_retry_and_timeout(st, client):
    h, uid = login(client)
    assert client.post("/exports", json={"sourceKey": "0" * 64}, headers=h).status_code == 404  # upload first
    data = b"MThd song"
    key = hashlib.sha256(data).hexdigest()
    client.put(client.post("/objects/presign", json={"method": "PUT", "key": key}, headers=h).json()["url"], content=data)
    job = client.post("/exports", json={"sourceKey": key, "options": {"res": "720p", "evil": "--rm"}}, headers=h).json()
    assert job["status"] == "queued"
    seen = []
    jobq.run_once(st.db, lambda params, user: (seen.append((params, user)), "f" * 64)[1])
    assert seen == [({"sourceKey": key, "res": "720p"}, uid)]  # unknown options never reach the exporter
    assert client.get(f"/exports/{job['id']}", headers=h).json() == {"id": job["id"], "kind": "export", "status": "done", "attempts": 1, "result": {"key": "f" * 64}, "error": None}
    # a failing render is retried, then marked failed
    j2 = client.post("/exports", json={"sourceKey": key}, headers=h).json()

    def boom(params, user):
        raise RuntimeError("ffmpeg crashed")

    for _ in range(3):
        jobq.run_once(st.db, boom)
    assert client.get(f"/exports/{j2['id']}", headers=h).json()["status"] == "failed"
    # a job stuck running past its timeout goes back to the queue
    j3 = jobq.enqueue(st.db, uid, "export", {"sourceKey": key})
    with st.db.tx() as c:
        c.execute("UPDATE jobs SET status='running', started_at=?, attempts=1 WHERE id=?", (time.time() - 99999, j3["id"]))
    assert jobq.reap(st.db) == 1
    assert jobq.get(st.db, uid, j3["id"])["status"] == "queued"


def test_account_deletion_purges_every_table_and_every_file(st, client):
    h, uid = login(client)
    push(client, h, [{"opId": "1", "kind": "attempt", "id": "a", "data": 1}, {"opId": "2", "kind": "lesson", "id": "L", "baseRev": 0, "data": LESSON}])
    data = b"recording bytes"
    key = hashlib.sha256(data).hexdigest()
    client.put(client.post("/objects/presign", json={"method": "PUT", "key": key}, headers=h).json()["url"], content=data)
    jobq.enqueue(st.db, uid, "export", {"sourceKey": key})
    hb, _ = login(client, "b@example.com")
    push(client, hb, [{"opId": "1", "kind": "attempt", "id": "b", "data": 1}])
    assert client.delete("/me", headers=h).json() == {"deleted": True}
    with st.db.tx() as c:
        for table in ("docs", "ops", "counters", "objects", "jobs"):
            assert c.execute(f"SELECT COUNT(*) AS n FROM {table} WHERE user_id=?", (uid,)).fetchone()["n"] == 0, table
        assert c.execute("SELECT COUNT(*) AS n FROM users WHERE id=?", (uid,)).fetchone()["n"] == 0
    assert not (st.objects.root / uid).exists()
    assert client.get("/me", headers=h).status_code == 401  # the old token is useless
    assert len(pull(client, hb)["changes"]) == 1  # other accounts untouched
