"""Evaluating the draft transcriber (plan C6.5 gate). Known melodies are synthesised as audio in
several timbres, with room reverb and noise, transcribed, and scored the usual way (as mir_eval's
transcription metrics):

  onset F1        an onset within 50 ms of a reference onset (pitch ignored)
  note F1         onset within 50 ms and the same pitch (within half a semitone)
  note F1 + off   … and the offset within 20 % of the note's length (at least 50 ms)

    uv run python -m analyzer.transcribe_eval      # writes evidence/phase-C6/transcription-eval.json

Per timbre the gate says whether note F1 reaches GATE_NOTE_F1 (0.90, the plan's hypothesis). The
DGX research (other models, real recordings, polyphony) uses the same metrics and this harness.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

from .midi_parse import parse_midi
from .transcribe import GATE_NOTE_F1, transcribe

ROOT = Path(__file__).resolve().parents[4]
SR = 16000


def melody(path: Path, limit: int | None = None) -> list[dict]:
    """the top voice of a MIDI file as a monophonic line (later notes cut earlier ones)"""
    parsed = parse_midi(str(path))
    notes = sorted((n for t in parsed.tracks for n in t.notes if 40 <= n.pitch <= 90), key=lambda n: (n.start, -n.pitch))
    out: list[dict] = []
    for n in notes:
        if out and abs(n.start - out[-1]["start"]) < 0.03:
            continue  # same chord: keep the top note
        if out and n.start < out[-1]["end"]:
            out[-1]["end"] = n.start
        out.append({"pitch": n.pitch, "start": n.start, "end": min(n.key_up, n.start + 2.0), "velocity": n.velocity})
    out = [n for n in out if n["end"] - n["start"] >= 0.08]
    return out[:limit] if limit else out


def synth(notes: list[dict], timbre: str, seed: int = 0, snr_db: float | None = 35, reverb: bool = True) -> np.ndarray:
    rng = np.random.default_rng(seed)
    t0 = min(n["start"] for n in notes)
    length = max(n["end"] for n in notes) - t0 + 1.0
    y = np.zeros(int(length * SR), np.float32)
    for n in notes:
        f = 440 * 2 ** ((n["pitch"] - 69) / 12)
        dur = n["end"] - n["start"]
        a = int((n["start"] - t0) * SR)
        m = int((dur + (0.25 if timbre in ("piano", "pluck") else 0.03)) * SR)
        t = np.arange(m) / SR
        amp = 0.25 + 0.6 * n["velocity"] / 127
        if timbre == "sine":
            s = np.sin(2 * np.pi * f * t) * np.minimum(1, t / 0.01) * np.where(t < dur, 1, np.exp(-(t - dur) / 0.02))
        elif timbre == "piano":
            s = sum((1 / k) * np.sin(2 * np.pi * f * k * t) * np.exp(-t * (1.2 + k * 0.8)) for k in range(1, 7))
            s *= np.minimum(1, t / 0.004) * np.where(t < dur, 1, np.exp(-(t - dur) / 0.08))
        elif timbre == "flute":
            vib = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * t) * np.minimum(1, t / 0.3)
            ph = 2 * np.pi * np.cumsum(f * vib) / SR
            s = np.sin(ph) + 0.35 * np.sin(2 * ph) + 0.12 * np.sin(3 * ph) + 0.03 * rng.standard_normal(m)
            s *= np.minimum(1, t / 0.05) * np.where(t < dur, 1, np.exp(-(t - dur) / 0.03))
        else:  # pluck: Karplus–Strong
            period = max(2, int(round(SR / f)))
            buf = rng.uniform(-1, 1, period)
            s = np.zeros(m)
            for i in range(m):
                s[i] = buf[i % period]
                buf[i % period] = 0.996 * 0.5 * (buf[i % period] + buf[(i + 1) % period])
            s *= np.where(t < dur, 1, np.exp(-(t - dur) / 0.05))
        end = min(len(y), a + m)
        y[a:end] += (amp * s[: end - a]).astype(np.float32)
    if reverb:
        ir_t = np.arange(int(0.35 * SR)) / SR
        ir = rng.standard_normal(len(ir_t)) * np.exp(-ir_t / 0.08) * 0.12
        ir[0] = 1.0
        y = np.convolve(y, ir)[: len(y)].astype(np.float32)
    if snr_db is not None:
        p = float(np.mean(y * y)) or 1e-9
        y += (rng.standard_normal(len(y)) * np.sqrt(p / 10 ** (snr_db / 10))).astype(np.float32)
    return y / (np.max(np.abs(y)) or 1)


def score(ref: list[dict], est: list[dict], t0: float = 0.0) -> dict:
    """greedy one-to-one matching, as mir_eval does for these tolerances"""
    ref = [{**n, "start": n["start"] - t0, "end": n["end"] - t0} for n in ref]

    def f1(match) -> float:
        used: set[int] = set()
        hits = 0
        for r in ref:
            best = None
            for j, e in enumerate(est):
                if j in used or not match(r, e):
                    continue
                if best is None or abs(e["start"] - r["start"]) < abs(est[best]["start"] - r["start"]):
                    best = j
            if best is not None:
                used.add(best)
                hits += 1
        p = hits / len(est) if est else 0.0
        rc = hits / len(ref) if ref else 0.0
        return round(2 * p * rc / (p + rc), 4) if p + rc else 0.0

    on = lambda r, e: abs(e["start"] - r["start"]) <= 0.05  # noqa: E731
    note = lambda r, e: on(r, e) and abs(e["pitch"] - r["pitch"]) < 0.5  # noqa: E731
    off = lambda r, e: note(r, e) and abs(e["end"] - r["end"]) <= max(0.05, 0.2 * (r["end"] - r["start"]))  # noqa: E731
    return {"onsetF1": f1(on), "noteF1": f1(note), "noteF1Offset": f1(off), "refNotes": len(ref), "estNotes": len(est)}


def sources(limit_files: int | None = None) -> list[tuple[str, list[dict]]]:
    files = [ROOT / "examples" / "jan gan man_piano_lead.mid"]
    labels = json.loads((ROOT / "fixtures" / "eval" / "labels.json").read_text(encoding="utf-8"))
    files += [ROOT / "fixtures" / "eval" / f"{k}.mid" for k, v in labels.items() if v["kind"] == "tonal"]
    out = []
    for f in files[:limit_files]:
        m = melody(f, 60)
        if len(m) >= 8:
            out.append((f.stem, m))
    return out


def run(limit_files: int | None = None, timbres=("sine", "piano", "flute", "pluck")) -> dict:
    rows = []
    for name, ref in sources(limit_files):
        for k, timbre in enumerate(timbres):
            audio = synth(ref, timbre, seed=k)
            est = transcribe(audio, SR)
            rows.append({"song": name, "timbre": timbre, **score(ref, est, min(n["start"] for n in ref))})
    by = {}
    for t in timbres:
        rs = [r for r in rows if r["timbre"] == t]
        mean = lambda k: round(sum(r[k] for r in rs) / len(rs), 3)  # noqa: E731
        by[t] = {"onsetF1": mean("onsetF1"), "noteF1": mean("noteF1"), "noteF1Offset": mean("noteF1Offset"), "songs": len(rs), "passesGate": mean("noteF1") >= GATE_NOTE_F1}
    return {"gateNoteF1": GATE_NOTE_F1, "byTimbre": by, "rows": rows}


def chords(path: Path, limit: int = 80) -> list[dict]:
    """every note of a file in the piano's middle range (chords and melody): the polyphonic reference"""
    parsed = parse_midi(str(path))
    notes = sorted(({"pitch": n.pitch, "start": n.start, "end": min(n.key_up, n.start + 2.0), "velocity": n.velocity} for t in parsed.tracks for n in t.notes if 36 <= n.pitch <= 96), key=lambda n: (n["start"], n["pitch"]))
    return notes[:limit]


def run_poly(limit_files: int = 6) -> dict:
    """polyphonic piano: the CPU baseline (and the model, when installed), clean and in a room"""
    from . import transcribe_model
    from .transcribe_poly import transcribe_poly

    labels = json.loads((ROOT / "fixtures" / "eval" / "labels.json").read_text(encoding="utf-8"))
    files = [ROOT / "fixtures" / "eval" / f"{k}.mid" for k, v in labels.items() if v["kind"] == "tonal"][:limit_files]
    engines = {"baseline": transcribe_poly}
    if transcribe_model.available():
        engines["model"] = transcribe_model.transcribe_with_model
    rows = []
    for f in files:
        ref = chords(f)
        t0 = min(n["start"] for n in ref)
        for room in (False, True):
            audio = synth(ref, "piano", seed=3, snr_db=35 if room else None, reverb=room)
            for name, fn in engines.items():
                rows.append({"song": f.stem, "engine": name, "room": room, **score(ref, fn(audio, SR), t0)})
    summary = {}
    for name in engines:
        for room in (False, True):
            rs = [r for r in rows if r["engine"] == name and r["room"] == room]
            mean = lambda k: round(sum(r[k] for r in rs) / len(rs), 3)  # noqa: E731
            summary[f"{name}-{'room' if room else 'clean'}"] = {"onsetF1": mean("onsetF1"), "noteF1": mean("noteF1"), "noteF1Offset": mean("noteF1Offset"), "songs": len(rs), "passesGate": mean("noteF1") >= GATE_NOTE_F1}
    return {"gateNoteF1": GATE_NOTE_F1, "summary": summary, "rows": rows}


def main() -> None:
    if len(sys.argv) > 1 and sys.argv[1] == "poly":
        rp = run_poly(int(sys.argv[2]) if len(sys.argv) > 2 else 6)
        out = ROOT / "evidence" / "phase-C6" / "transcription-poly-eval.json"
        out.write_text(json.dumps(rp, indent=1) + "\n", encoding="utf-8")
        json.dump(rp["summary"], sys.stdout, indent=1)
        print()
        return
    r = run(int(sys.argv[1]) if len(sys.argv) > 1 else 10)
    out = ROOT / "evidence" / "phase-C6" / "transcription-eval.json"
    out.write_text(json.dumps(r, indent=1) + "\n", encoding="utf-8")
    json.dump(r["byTimbre"], sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    main()
