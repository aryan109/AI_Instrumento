"""FastAPI service. Replaces legacy/app.py's http.server API and closes its path-traversal holes:
files are only ever addressed by an example name from a fixed listing or by a content hash.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from typing import Literal
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .analysis import ANALYSIS_VERSION, analyse
from .export import export_lead_midi
from .timeline import Selection, build_timeline, title_from_stem

REPO_ROOT = Path(__file__).resolve().parents[4]
EXAMPLES_DIR = Path(os.environ.get("INSTRUMENTO_EXAMPLES", REPO_ROOT / "examples")).resolve()
UPLOAD_DIR = Path(os.environ.get("INSTRUMENTO_UPLOADS", REPO_ROOT / "services" / "analyzer" / ".data" / "uploads"))
ANALYSIS_DIR = Path(os.environ.get("INSTRUMENTO_ANALYSIS", REPO_ROOT / "services" / "analyzer" / ".data" / "analysis"))
MAX_UPLOAD = 8 * 1024 * 1024
ID_RE = re.compile(r"^[0-9a-f]{16}$")

app = FastAPI(title="AI Instrumento Analyzer", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    # the web app, and the desktop app (Tauri serves its pages from these origins)
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000", "http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _examples() -> dict[str, Path]:
    if not EXAMPLES_DIR.is_dir():
        return {}
    return {p.name: p for p in sorted(EXAMPLES_DIR.iterdir()) if p.suffix.lower() in (".mid", ".midi")}


def _upload_path(score_id: str) -> Path:
    if not ID_RE.match(score_id):
        raise HTTPException(400, "invalid score id")
    path = UPLOAD_DIR / f"{score_id}.mid"
    if not path.exists():
        raise HTTPException(404, "score not found")
    return path


@lru_cache(maxsize=64)
def _cached_timeline(path: str, mtime: float, selection: str) -> dict:
    return build_timeline(path, selection)  # type: ignore[arg-type]


def _timeline(path: Path, selection: Selection) -> dict:
    try:
        return _cached_timeline(str(path), path.stat().st_mtime, selection)
    except (OSError, ValueError, EOFError) as exc:
        raise HTTPException(422, f"could not analyse MIDI: {exc}") from exc


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.get("/examples")
def list_examples() -> list[dict]:
    return [{"name": name, "size": p.stat().st_size} for name, p in _examples().items()]


@app.get("/examples/{name}/timeline")
def example_timeline(name: str, selection: Selection = Query("lead")) -> dict:
    path = _examples().get(name)
    if path is None:
        raise HTTPException(404, "example not found")
    return _timeline(path, selection)


MAX_AUDIO = 60 * 1024 * 1024  # a few minutes of 16 kHz mono WAV


@app.post("/transcribe")
async def transcribe_audio(file: UploadFile, mode: str = Query("melody", pattern="^(melody|piano)$")) -> dict:
    """a draft of the notes of a single melody line in a WAV recording (plan C6.5 baseline); always
    labelled a draft, never used for scoring; includes the notes as a MIDI file (base64)"""
    import base64

    from .transcribe import notes_to_midi, transcribe_piano_wav, transcribe_wav

    data = await file.read(MAX_AUDIO + 1)
    if len(data) > MAX_AUDIO:
        raise HTTPException(413, "recording too long; send 16 kHz mono WAV, up to a few minutes")
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise HTTPException(415, "send a PCM WAV file")
    try:
        out = transcribe_wav(data) if mode == "melody" else transcribe_piano_wav(data)
    except Exception as exc:  # noqa: BLE001 — a bad WAV is the sender's problem
        raise HTTPException(422, f"could not read this recording: {exc}") from exc
    return {**out, "midiBase64": base64.b64encode(notes_to_midi(out["notes"])).decode()}


@app.post("/scores")
async def upload_score(file: UploadFile, selection: Selection = Query("lead")) -> dict:
    data = await file.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "file too large")
    if not data.startswith(b"MThd"):
        raise HTTPException(415, "not a standard MIDI file")
    score_id = hashlib.sha256(data).hexdigest()[:16]
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    path = UPLOAD_DIR / f"{score_id}.mid"
    if not path.exists():
        path.write_bytes(data)
    timeline = _timeline(path, selection)
    if file.filename:
        stem = Path(file.filename).stem
        timeline = {**timeline, "meta": {**timeline["meta"], "title": title_from_stem(stem), "sourceFile": Path(file.filename).name}}
    return {"id": score_id, "timeline": timeline}


@app.get("/scores/{score_id}/timeline")
def score_timeline(score_id: str, selection: Selection = Query("lead")) -> dict:
    return _timeline(_upload_path(score_id), selection)


@app.get("/scores/{score_id}/lead.mid")
def score_lead(score_id: str) -> Response:
    return _lead_response(_upload_path(score_id))


@app.get("/examples/{name}/lead.mid")
def example_lead(name: str) -> Response:
    path = _examples().get(name)
    if path is None:
        raise HTTPException(404, "example not found")
    return _lead_response(path)


@app.get("/examples/{name}/file.mid")
def example_file(name: str) -> Response:
    """the example's original file, every track (for the guitar and drum views)"""
    path = _examples().get(name)
    if path is None:
        raise HTTPException(404, "example not found")
    return Response(path.read_bytes(), media_type="audio/midi")


def _lead_response(path: Path) -> Response:
    try:
        data = export_lead_midi(str(path))
    except (OSError, ValueError, EOFError) as exc:
        raise HTTPException(422, f"could not export lead: {exc}") from exc
    return Response(
        data,
        media_type="audio/midi",
        headers={"Content-Disposition": f'attachment; filename="{path.stem}_piano_lead.mid"'},
    )


# ---------------------------------------------------------------- analysis jobs (plan P5.2)
# Analysis runs off the request thread. Results are cached per (source hash, analyzer version):
# a new analyzer version produces a new result next to the old one, and user corrections live in
# the app's own store, so re-running never overwrites them.

# "file": the file's tempo map; "estimate": beats and bars found in the playing (C6.3b)
Grid = Literal["file", "estimate"]

_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="analysis")
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


def _source_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:16]


def _analysis_file(source_hash: str, grid: str = "file") -> Path:
    return ANALYSIS_DIR / f"{source_hash}.{ANALYSIS_VERSION}{'' if grid == 'file' else '.' + grid}.json"


def _cached_analysis(path: Path, grid: str = "file") -> dict | None:
    f = _analysis_file(_source_hash(path), grid)
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else None


def _run_job(job_id: str, path: Path, grid: str = "file") -> None:
    with _jobs_lock:
        _jobs[job_id]["status"] = "running"
    try:
        result = analyse(path, grid=grid)
        ANALYSIS_DIR.mkdir(parents=True, exist_ok=True)
        _analysis_file(result["sourceHash"], grid).write_text(json.dumps(result), encoding="utf-8")
        with _jobs_lock:
            _jobs[job_id].update(status="done", result=result)
    except (OSError, ValueError, EOFError) as exc:
        with _jobs_lock:
            _jobs[job_id].update(status="error", error=f"could not analyse MIDI: {exc}")


def _start_analysis(path: Path, force: bool, grid: str = "file") -> dict:
    cached = None if force else _cached_analysis(path, grid)
    job_id = uuid.uuid4().hex[:16]
    job = {"id": job_id, "status": "done" if cached else "queued", "analyzerVersion": ANALYSIS_VERSION}
    if cached:
        job["result"] = cached
    with _jobs_lock:
        _jobs[job_id] = job
        if len(_jobs) > 256:  # keep the job table small; results stay on disk
            for old in list(_jobs)[:-256]:
                _jobs.pop(old, None)
    if not cached:
        _pool.submit(_run_job, job_id, path, grid)
    return {k: v for k, v in job.items() if k != "result"}


@app.post("/scores/{score_id}/analysis", status_code=202)
def analyse_score(score_id: str, force: bool = Query(False), grid: Grid = Query("file")) -> dict:
    return _start_analysis(_upload_path(score_id), force, grid)


@app.post("/examples/{name}/analysis", status_code=202)
def analyse_example(name: str, force: bool = Query(False), grid: Grid = Query("file")) -> dict:
    path = _examples().get(name)
    if path is None:
        raise HTTPException(404, "example not found")
    return _start_analysis(path, force, grid)


@app.get("/analysis/jobs/{job_id}")
def analysis_job(job_id: str) -> dict:
    if not ID_RE.match(job_id):
        raise HTTPException(400, "invalid job id")
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise HTTPException(404, "job not found")
        return dict(job)


@app.get("/scores/{score_id}/analysis")
def score_analysis(score_id: str, grid: Grid = Query("file")) -> dict:
    cached = _cached_analysis(_upload_path(score_id), grid)
    if cached is None:
        raise HTTPException(404, "not analysed yet")
    return cached
