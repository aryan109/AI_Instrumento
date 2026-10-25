"""Polyphonic transcription with a trained model (plan C6.5, for the DGX Spark or any machine with
the model): an ONNX network that outputs per-frame onset and note ("frame") probabilities for the 88
piano keys — Spotify's Basic Pitch (Apache-2.0) by default, or an Onsets-and-Frames export.

    KEYSUTRA_TRANSCRIBE_MODEL=/models/basic-pitch/nmp.onnx   the model file
    KEYSUTRA_MODEL_PRESET=basic-pitch | onsets-frames         how to feed it (default basic-pitch)
    KEYSUTRA_MODEL_OUTPUTS=onset=<name>,frame=<name>          output names, if not found by shape

`pip install onnxruntime` (or onnxruntime-gpu on the DGX). Without the model or onnxruntime, the CPU
baseline (transcribe_poly) is used. Long recordings are cut into overlapping windows; the overlap
is trimmed when the posteriorgrams are stitched, and `posteriorgram_notes` decodes them.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .transcribe_poly import posteriorgram_notes


@dataclass(frozen=True)
class Preset:
    sample_rate: int
    window: int  # samples per model call
    hop: int  # samples per output frame
    overlap_frames: int  # frames shared by neighbouring windows
    midi_offset: int  # MIDI number of the first output bin
    input_shape: str  # "batch,samples,1" or "batch,samples"


PRESETS = {
    # Basic Pitch: 2 s windows at 22.05 kHz, 256-sample hop (≈ 86 frames/s), 88 keys from A0
    "basic-pitch": Preset(22050, 43844, 256, 30, 21, "batch,samples,1"),
    # Onsets and Frames (exported): 16 kHz, 512-sample hop (31.25 frames/s), 88 keys from A0
    "onsets-frames": Preset(16000, 16000 * 10, 512, 16, 21, "batch,samples"),
}


def model_path() -> Path | None:
    p = os.environ.get("KEYSUTRA_TRANSCRIBE_MODEL")
    return Path(p) if p and Path(p).exists() else None


def available() -> bool:
    if model_path() is None:
        return False
    try:
        import onnxruntime  # noqa: F401
    except ImportError:
        return False
    return True


def windows(n: int, preset: Preset) -> list[tuple[int, int]]:
    """(start, end) sample ranges covering n samples, neighbours sharing overlap_frames frames"""
    step = preset.window - preset.overlap_frames * preset.hop
    out = []
    s = 0
    while True:
        out.append((s, s + preset.window))
        if s + preset.window >= n:
            break
        s += step
    return out


def stitch(parts: list[np.ndarray], preset: Preset, total_frames: int) -> np.ndarray:
    """join per-window posteriorgrams (frames × keys), dropping half the overlap on each side"""
    half = preset.overlap_frames // 2
    kept = []
    for i, p in enumerate(parts):
        a = 0 if i == 0 else half
        b = len(p) if i == len(parts) - 1 else len(p) - (preset.overlap_frames - half)
        kept.append(p[a:b])
    out = np.concatenate(kept, axis=0) if kept else np.zeros((0, 88), np.float32)
    return out[:total_frames]


def _pick_outputs(session, sample: dict[str, np.ndarray]) -> tuple[str, str]:
    """onset and frame output names: from KEYSUTRA_MODEL_OUTPUTS, else the two 88-key outputs —
    onsets are the sparser of the two"""
    spec = os.environ.get("KEYSUTRA_MODEL_OUTPUTS")
    if spec:
        named = dict(kv.split("=", 1) for kv in spec.split(","))
        return named["onset"], named["frame"]
    cands = [k for k, v in sample.items() if v.shape[-1] == 88]
    if len(cands) < 2:
        raise RuntimeError(f"cannot tell the model's onset and frame outputs apart ({list(sample)}); set KEYSUTRA_MODEL_OUTPUTS")
    cands.sort(key=lambda k: float(sample[k].mean()))
    return cands[0], cands[1]


def transcribe_with_model(x: np.ndarray, sr: int, path: Path | None = None, preset_name: str | None = None) -> list[dict]:
    import onnxruntime as ort

    from .transcribe import _resample

    preset = PRESETS[preset_name or os.environ.get("KEYSUTRA_MODEL_PRESET", "basic-pitch")]
    path = path or model_path()
    if path is None:
        raise RuntimeError("no transcription model (set KEYSUTRA_TRANSCRIBE_MODEL)")
    providers = [p for p in ("CUDAExecutionProvider", "CPUExecutionProvider") if p in ort.get_available_providers()]
    sess = ort.InferenceSession(str(path), providers=providers)
    inp = sess.get_inputs()[0].name
    y = _resample(x.astype(np.float32), sr, preset.sample_rate)
    total = int(np.ceil(len(y) / preset.hop))
    onsets, frames = [], []
    names: tuple[str, str] | None = None
    for a, b in windows(len(y), preset):
        chunk = np.zeros(preset.window, np.float32)
        seg = y[a:b]
        chunk[: len(seg)] = seg
        feed = chunk[None, :, None] if preset.input_shape == "batch,samples,1" else chunk[None, :]
        out = dict(zip([o.name for o in sess.get_outputs()], sess.run(None, {inp: feed})))
        out = {k: np.squeeze(v, axis=0) for k, v in out.items()}
        names = names or _pick_outputs(sess, out)
        onsets.append(out[names[0]])
        frames.append(out[names[1]])
    fps = preset.sample_rate / preset.hop
    return posteriorgram_notes(stitch(onsets, preset, total), stitch(frames, preset, total), fps, preset.midi_offset)
