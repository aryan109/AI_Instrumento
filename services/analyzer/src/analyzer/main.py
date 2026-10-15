"""FastAPI service. Replaces legacy/app.py's http.server API and closes its path-traversal holes:
files are only ever addressed by an example name from a fixed listing or by a content hash.
"""

from __future__ import annotations

import hashlib
import os
import re
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response

from .export import export_lead_midi
from .timeline import Selection, build_timeline, title_from_stem

REPO_ROOT = Path(__file__).resolve().parents[4]
EXAMPLES_DIR = Path(os.environ.get("INSTRUMENTO_EXAMPLES", REPO_ROOT / "examples")).resolve()
UPLOAD_DIR = Path(os.environ.get("INSTRUMENTO_UPLOADS", REPO_ROOT / "services" / "analyzer" / ".data" / "uploads"))
MAX_UPLOAD = 8 * 1024 * 1024
ID_RE = re.compile(r"^[0-9a-f]{16}$")

app = FastAPI(title="AI Instrumento Analyzer", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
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
