"""Remote job runner (plan X5): the worker contract, leases, limits, retries, the cloud fallback,
and a real kill-the-worker run (a worker process is killed mid-job; the job finishes elsewhere)."""

import base64
import hashlib
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient

from api import remote
from api.db import Database
from api.main import State, create_app

TOKEN = "dgx:s3cret-token-for-tests"
W = {"X-Worker": "dgx", "X-Worker-Token": "s3cret-token-for-tests"}
MIDI = b"MThd\x00\x00\x00\x06\x00\x00\x00\x01\x01\xe0" + b"MTrk\x00\x00\x00\x04\x00\xff\x2f\x00"


@pytest.fixture
def st(tmp_path, monkeypatch):
    monkeypatch.setenv("KEYSUTRA_DEV_AUTH", "1")
    monkeypatch.setenv("KEYSUTRA_WORKER_TOKENS", TOKEN)
    return State(db=Database(tmp_path / "t.db"), secret=b"test-secret", object_root=tmp_path / "objects")


@pytest.fixture
def client(st):
    return TestClient(create_app(st))  # no lifespan: the dispatcher does not run here


def user_with_song(client, st, email="a@example.com"):
    r = client.post("/auth/dev-login", json={"email": email})
    auth, uid = {"Authorization": f"Bearer {r.json()['token']}"}, r.json()["userId"]
    key = hashlib.sha256(MIDI).hexdigest()
    st.objects.put(uid, key, MIDI, "audio/midi")
    return auth, uid, key


def test_worker_contract(client, st):
    auth, uid, key = user_with_song(client, st)
    assert client.post("/workers/claim", json={"kinds": ["analysis"]}, headers={"X-Worker": "dgx", "X-Worker-Token": "wrong-token-xxxxxxxx"}).status_code == 401
    assert client.post("/workers/claim", json={"kinds": ["analysis"]}, headers=W).status_code == 204  # nothing queued
    job = client.post("/analysis-jobs", json={"sourceKey": key, "grid": "estimate"}, headers=auth).json()
    assert job["status"] == "queued"
    got = client.post("/workers/claim", json={"kinds": ["analysis"]}, headers=W)
    assert got.status_code == 200
    j = got.json()
    assert j["id"] == job["id"] and j["params"]["grid"] == "estimate" and j["attempt"] == 1
    assert base64.b64decode(j["source"]) == MIDI
    assert "userId" not in j  # a worker never learns whose song it is
    assert j["limits"]["maxSeconds"] == 180
    # only the worker holding the lease may renew or finish it
    other = {"X-Worker": "other", "X-Worker-Token": "another-secret-0000"}
    assert client.post(f"/workers/jobs/{j['id']}/complete", json={"result": {}}, headers=other).status_code == 401
    assert client.post(f"/workers/jobs/{j['id']}/heartbeat", headers=W).status_code == 200
    assert client.post(f"/workers/jobs/{j['id']}/complete", json={"result": {"bpm": 100}}, headers=W).json() == {"ok": True}
    assert client.post(f"/workers/jobs/{j['id']}/complete", json={"result": {}}, headers=W).status_code == 409
    done = client.get(f"/analysis-jobs/{job['id']}", headers=auth).json()
    assert done["status"] == "done" and done["result"] == {"bpm": 100} and done["worker"] == "dgx"
    # another user cannot see it
    other_auth, _, _ = user_with_song(client, st, "b@example.com")
    assert client.get(f"/analysis-jobs/{job['id']}", headers=other_auth).status_code == 404
    # the worker list shows it healthy
    ws = client.get("/workers", headers=auth).json()["workers"]
    assert ws[0]["id"] == "dgx" and ws[0]["healthy"] and ws[0]["kinds"] == ["analysis"]


def test_retries_and_permanent_failures(client, st):
    auth, uid, key = user_with_song(client, st)
    jid = remote.enqueue(st.db, uid, "analysis", {"sourceKey": key})["id"]
    for attempt in (1, 2, 3):
        j = remote.claim(st.db, "dgx", ["analysis"])
        assert j and j["attempt"] == attempt
        remote.fail(st.db, jid, "dgx", "boom")
    assert remote.get(st.db, uid, jid)["status"] == "failed"
    # a worker that cannot run a kind says so: no retry
    jid2 = remote.enqueue(st.db, uid, "transcription", {"sourceKey": key})["id"]
    remote.claim(st.db, "dgx", ["transcription"])
    remote.fail(st.db, jid2, "dgx", "no model", retry=False)
    assert remote.get(st.db, uid, jid2)["status"] == "failed"


def test_leases_and_time_limits(st, monkeypatch, client):
    monkeypatch.setenv("KEYSUTRA_JOB_LEASE", "10")
    auth, uid, key = user_with_song(client, st)
    jid = remote.enqueue(st.db, uid, "analysis", {"sourceKey": key}, limits={"maxSeconds": 25})["id"]
    t0 = time.time()
    j = remote.claim(st.db, "dgx", ["analysis"], now=t0)
    assert j["leaseUntil"] == pytest.approx(t0 + 10)
    assert remote.reap(st.db, now=t0 + 5) == 0  # lease still good
    assert remote.renew(st.db, jid, "dgx", now=t0 + 20) == pytest.approx(t0 + 25)  # never past the limit
    assert remote.reap(st.db, now=t0 + 26) == 1
    assert remote.get(st.db, uid, jid)["error"] == "over the time limit"
    # a lost lease (dead worker): back to the queue, then someone else gets it
    jid2 = remote.enqueue(st.db, uid, "analysis", {"sourceKey": key})["id"]
    remote.claim(st.db, "dgx", ["analysis"], now=t0)
    assert remote.reap(st.db, now=t0 + 11) == 1
    assert remote.get(st.db, uid, jid2)["status"] == "queued"
    assert remote.renew(st.db, jid2, "dgx") is None  # the old worker has lost it
    assert remote.claim(st.db, "cloud", ["analysis"], local=True)["id"] == jid2


def test_cloud_fallback_only_when_no_remote_can_take_it(st, monkeypatch, client):
    monkeypatch.setenv("KEYSUTRA_FALLBACK_AFTER", "20")
    auth, uid, key = user_with_song(client, st)
    t0 = time.time()
    remote.heartbeat_worker(st.db, "dgx", ["analysis"], now=t0)
    jid = remote.enqueue(st.db, uid, "analysis", {"sourceKey": key})["id"]
    assert remote.claim(st.db, "cloud", ["analysis"], local=True, now=t0 + 1) is None  # the DGX is up: leave it
    assert remote.claim(st.db, "cloud", ["analysis"], local=True, now=t0 + 25)["id"] == jid  # waited too long
    jid2 = remote.enqueue(st.db, uid, "analysis", {"sourceKey": key})["id"]
    assert remote.claim(st.db, "cloud", ["analysis"], local=True, now=time.time() + 60)["id"] == jid2  # the DGX went quiet
    jid3 = remote.enqueue(st.db, uid, "analysis", {"sourceKey": key}, target="any")["id"]
    remote.heartbeat_worker(st.db, "dgx", ["analysis"])
    assert remote.claim(st.db, "cloud", ["analysis"], local=True)["id"] == jid3  # 'any' jobs: whoever is free


def test_source_size_limit(client, st):
    auth, uid, key = user_with_song(client, st)
    remote.enqueue(st.db, uid, "analysis", {"sourceKey": key}, limits={"maxSourceBytes": 10})
    assert client.post("/workers/claim", json={"kinds": ["analysis"]}, headers=W).status_code == 204
    with st.db.tx() as c:
        row = c.execute("SELECT status, error FROM jobs").fetchone()
    assert row["status"] == "failed" and "size limit" in row["error"]


def free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def test_kill_the_worker_and_the_job_finishes_elsewhere(tmp_path, monkeypatch):
    monkeypatch.setenv("KEYSUTRA_DEV_AUTH", "1")
    monkeypatch.setenv("KEYSUTRA_WORKER_TOKENS", TOKEN)
    monkeypatch.setenv("KEYSUTRA_JOB_LEASE", "1.5")
    monkeypatch.setenv("KEYSUTRA_WORKER_HEALTHY", "2")
    monkeypatch.setenv("KEYSUTRA_FALLBACK_AFTER", "120")
    monkeypatch.setenv("KEYSUTRA_FAKE_ANALYSIS", "0")  # the cloud worker's (fake) analysis is instant
    st = State(db=Database(tmp_path / "t.db"), secret=b"test-secret", object_root=tmp_path / "objects")
    app = create_app(st)
    port = free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    th = threading.Thread(target=server.run, daemon=True)
    th.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    api = f"http://127.0.0.1:{port}"
    proc = None
    try:
        import httpx

        r = httpx.post(f"{api}/auth/dev-login", json={"email": "k@example.com"})
        auth, uid = {"Authorization": f"Bearer {r.json()['token']}"}, r.json()["userId"]
        key = hashlib.sha256(MIDI).hexdigest()
        st.objects.put(uid, key, MIDI, "audio/midi")
        # the DGX worker: its first attempt takes 30 s
        proc = subprocess.Popen(
            [sys.executable, "-m", "api.worker", "--api", api, "--name", "dgx", "--token", "s3cret-token-for-tests", "--fake-seconds", "30"],
            cwd=Path(__file__).resolve().parents[1],
        )
        for _ in range(100):  # wait for it to register, so the job is left to it
            if any(w["healthy"] for w in httpx.get(f"{api}/workers", headers=auth).json()["workers"]):
                break
            time.sleep(0.1)
        jid = httpx.post(f"{api}/analysis-jobs", json={"sourceKey": key}, headers=auth).json()["id"]
        for _ in range(100):
            j = httpx.get(f"{api}/analysis-jobs/{jid}", headers=auth).json()
            if j["status"] == "running":
                break
            time.sleep(0.1)
        assert j["status"] == "running" and j["worker"] == "dgx"
        time.sleep(2)  # it is renewing its lease, so the job stays with it
        assert httpx.get(f"{api}/analysis-jobs/{jid}", headers=auth).json()["worker"] == "dgx"
        proc.kill()
        proc.wait(10)
        for _ in range(150):
            j = httpx.get(f"{api}/analysis-jobs/{jid}", headers=auth).json()
            if j["status"] == "done":
                break
            time.sleep(0.1)
        assert j["status"] == "done", j
        assert j["worker"] == "cloud" and j["attempts"] == 2 and j["result"]["attempt"] == 2
    finally:
        if proc and proc.poll() is None:
            proc.kill()
        server.should_exit = True
        th.join(10)


def test_transcription_jobs(client, st):
    auth, uid, key = user_with_song(client, st)
    j = client.post("/transcription-jobs", json={"sourceKey": key, "mode": "piano"}, headers=auth).json()
    got = client.post("/workers/claim", json={"kinds": ["transcription"]}, headers=W).json()
    assert got["id"] == j["id"] and got["params"]["mode"] == "piano" and got["limits"]["maxSeconds"] == 1800
    client.post(f"/workers/jobs/{j['id']}/complete", json={"result": {"notes": [], "kind": "polyphonic"}}, headers=W)
    assert client.get(f"/transcription-jobs/{j['id']}", headers=auth).json()["result"]["kind"] == "polyphonic"
    # the analyzer next to a worker says when it cannot: no retry
    from api.worker import Unavailable, transcription_handler_for

    with pytest.raises(Unavailable):
        transcription_handler_for("http://127.0.0.1:9", 1)({}, b"MThd", 1)
