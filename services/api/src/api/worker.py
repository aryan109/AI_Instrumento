"""A remote worker (plan X5): run it on the DGX Spark (or any machine that can reach the API).

    uv run --project services/api python -m api.worker --api http://127.0.0.1:8100 \\
        --name dgx --token <secret> [--kinds analysis] [--analyzer http://127.0.0.1:8000]

It registers with a heartbeat, claims jobs it can run, renews each job's lease while it works,
enforces the job's time limit itself, and reports the result or the error. Kill it at any time:
its jobs go back to the queue when their leases run out. The same handlers run inside the API as
the cloud fallback worker.
"""

from __future__ import annotations

import argparse
import base64
import os
import platform
import threading
import time
from typing import Callable

import httpx

Handler = Callable[[dict, bytes, int], dict]
"""(params, source file bytes, attempt) -> result"""


class Unavailable(Exception):
    """this worker cannot run this kind of job (do not retry here)"""


def analysis_handler(analyzer: str, timeout: float) -> Handler:
    """song analysis through the analyzer service next to this worker"""

    def run(params: dict, source: bytes, attempt: int) -> dict:
        with httpx.Client(base_url=analyzer, timeout=timeout) as h:
            r = h.post("/scores", params={"selection": params.get("selection", "lead")}, files={"file": ("song.mid", source, "audio/midi")})
            r.raise_for_status()
            score = r.json()["id"]
            job = h.post(f"/scores/{score}/analysis", params={"grid": params.get("grid", "file")}).json()
            until = time.time() + timeout
            while job.get("status") != "done":
                if job.get("status") == "error":
                    raise RuntimeError(job.get("error") or "analysis failed")
                if time.time() > until:
                    raise TimeoutError("analysis took too long")
                time.sleep(0.25)
                job = h.get(f"/analysis/jobs/{job['id']}").json()
            if "result" not in job:  # a cached analysis answers "done" without the body
                job = h.get(f"/analysis/jobs/{job['id']}").json()
            return job["result"]

    return run


def fake_handler(seconds: float) -> Handler:
    """for tests: the first attempt works for `seconds` (long enough to be killed), later ones finish at once"""

    def run(params: dict, source: bytes, attempt: int) -> dict:
        if attempt == 1:
            time.sleep(seconds)
        return {"fake": True, "attempt": attempt, "bytes": len(source)}

    return run


def transcription_handler_for(analyzer: str, timeout: float) -> Handler:
    """draft transcription through the analyzer next to this worker (on the DGX it runs the trained
    model when KEYSUTRA_TRANSCRIBE_MODEL is set there); the source is a WAV recording"""

    def run(params: dict, source: bytes, attempt: int) -> dict:
        if source[:4] != b"RIFF":
            raise Unavailable("transcription needs a WAV recording")
        with httpx.Client(base_url=analyzer, timeout=timeout) as h:
            r = h.post("/transcribe", params={"mode": params.get("mode", "piano")}, files={"file": ("take.wav", source, "audio/wav")})
            if r.status_code in (404, 415):
                raise Unavailable(f"the analyzer cannot transcribe this ({r.status_code})")
            r.raise_for_status()
            return r.json()

    return run


def transcription_handler(params: dict, source: bytes, attempt: int) -> dict:
    raise Unavailable("no analyzer for transcription on this worker")


class Worker:
    def __init__(self, api: str, name: str, token: str, handlers: dict[str, Handler], poll: float = 1.0):
        self.http = httpx.Client(base_url=api, timeout=30, headers={"X-Worker": name, "X-Worker-Token": token})
        self.name = name
        self.handlers = handlers
        self.poll = poll
        self.stop = threading.Event()

    def beat(self) -> None:
        self.http.post("/workers/heartbeat", json={"kinds": sorted(self.handlers), "info": {"pid": os.getpid(), "host": platform.node()}}).raise_for_status()

    def run_job(self, job: dict) -> None:
        jid = job["id"]
        limit = float(job.get("limits", {}).get("maxSeconds", 1800))
        lost = threading.Event()
        done = threading.Event()

        def keep_lease():
            # renew at a third of the lease; stop if the server says the lease is gone
            every = max(0.3, (job["leaseUntil"] - time.time()) / 3)
            while not done.wait(every):
                r = self.http.post(f"/workers/jobs/{jid}/heartbeat")
                if r.status_code != 200:
                    lost.set()
                    return

        t = threading.Thread(target=keep_lease, daemon=True)
        t.start()
        result: dict = {}
        error: Exception | None = None

        def work():
            nonlocal result, error
            try:
                src = base64.b64decode(job.get("source") or "")
                result = self.handlers[job["kind"]](job["params"], src, job["attempt"])
            except Exception as e:  # noqa: BLE001
                error = e

        w = threading.Thread(target=work, daemon=True)
        w.start()
        w.join(limit)
        done.set()
        if lost.is_set():
            return  # someone else has the job now
        if w.is_alive():
            self.http.post(f"/workers/jobs/{jid}/fail", json={"error": f"over the time limit ({int(limit)} s)", "retry": False})
        elif error is not None:
            self.http.post(f"/workers/jobs/{jid}/fail", json={"error": str(error)[:400], "retry": not isinstance(error, Unavailable)})
        else:
            self.http.post(f"/workers/jobs/{jid}/complete", json={"result": result})

    def loop(self) -> None:
        last_beat = 0.0
        while not self.stop.is_set():
            try:
                if time.time() - last_beat > 3:
                    self.beat()
                    last_beat = time.time()
                r = self.http.post("/workers/claim", json={"kinds": sorted(self.handlers)})
                if r.status_code == 200:
                    self.run_job(r.json())
                    continue
            except httpx.HTTPError:
                pass  # the API is away: keep trying
            self.stop.wait(self.poll)


def main() -> None:
    ap = argparse.ArgumentParser(description="KeySutra remote job worker (X5)")
    ap.add_argument("--api", default=os.environ.get("KEYSUTRA_API_URL", "http://127.0.0.1:8100"))
    ap.add_argument("--name", default=os.environ.get("KEYSUTRA_WORKER_NAME", "dgx"))
    ap.add_argument("--token", default=os.environ.get("KEYSUTRA_WORKER_TOKEN", ""))
    ap.add_argument("--kinds", default="analysis")
    ap.add_argument("--analyzer", default=os.environ.get("KEYSUTRA_ANALYZER_URL", "http://127.0.0.1:8000"))
    ap.add_argument("--fake-seconds", type=float, default=None, help=argparse.SUPPRESS)
    a = ap.parse_args()
    handlers: dict[str, Handler] = {}
    for k in a.kinds.split(","):
        if k == "analysis":
            handlers[k] = fake_handler(a.fake_seconds) if a.fake_seconds is not None else analysis_handler(a.analyzer, 170)
        elif k == "transcription":
            handlers[k] = transcription_handler_for(a.analyzer, 1700)
    Worker(a.api, a.name, a.token, handlers).loop()


if __name__ == "__main__":
    main()
