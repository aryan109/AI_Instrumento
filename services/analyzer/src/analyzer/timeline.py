"""Builds the Performance Timeline (score.json) consumed by the render engine.

Everything the renderer needs to "decide" (camera path, phrase structure, effect cues) is
precomputed here, so the browser only evaluates render(t) and stays deterministic.
"""

from __future__ import annotations

import math
import re
import zlib
from pathlib import Path
from typing import Literal

from . import TIMELINE_VERSION
from .lead import PartScore, analyse_parts
from .midi_parse import Note, ParsedMidi, parse_midi

Selection = Literal["lead", "all"]

LEAD_IN = 3.5  # seconds of intro kept before the first note (title card)
TAIL = 3.0
CAMERA_STEP = 0.25
CAMERA_LOOKAHEAD = 2.6
CAMERA_PAD = 2
CAMERA_MIN_SPAN = 20
DYN_STEP = 0.1


def _r(x: float) -> float:
    return round(x, 4)


def title_from_stem(stem: str) -> str:
    stem = re.sub(r"_(piano_)?lead$", "", stem, flags=re.I)
    return " ".join(w.capitalize() for w in re.split(r"[\s_\-]+", stem) if w)


def _smooth(values: list[float], dt: float, tau: float) -> list[float]:
    """Zero-phase one-pole smoothing (forward + backward pass)."""
    if not values:
        return values
    a = 1 - math.exp(-dt / tau)
    out = values[:]
    for i in range(1, len(out)):
        out[i] = out[i - 1] + a * (out[i] - out[i - 1])
    for i in range(len(out) - 2, -1, -1):
        out[i] = out[i + 1] + a * (out[i] - out[i + 1])
    return out


def _beats(parsed: ParsedMidi, t0: float, t1: float) -> list[dict]:
    tempo = parsed.tempo
    sigs = [(tempo.tick_at_sec(s), num, den) for s, num, den in parsed.time_signatures]
    end_tick = tempo.tick_at_sec(t1)
    beats: list[dict] = []
    bar = 0
    for i, (sig_tick, num, den) in enumerate(sigs):
        next_tick = sigs[i + 1][0] if i + 1 < len(sigs) else end_tick + 1
        step = tempo.tpb * 4 / den
        tick = sig_tick
        k = 0
        while tick < next_tick and tick <= end_tick:
            if k % num == 0:
                bar += 1
            t = tempo.sec(round(tick))
            if t >= t0 - 1.0:
                beats.append({"t": _r(t), "bar": bar, "beat": k % num + 1})
            k += 1
            tick += step
    return beats


def _phrases(notes: list[Note], parsed: ParsedMidi) -> list[list[Note]]:
    phrases: list[list[Note]] = []
    current: list[Note] = []
    last_up = -1e9
    last_len = 0.0
    for n in notes:
        beat = parsed.tempo.tempo_at_sec(n.start) / 1e6
        gap = n.start - last_up
        if current and (gap > 0.9 * beat or (last_len >= 1.75 * beat and gap > 0.15 * beat)):
            phrases.append(current)
            current = []
        current.append(n)
        if n.key_up >= last_up:
            last_up = n.key_up
            last_len = n.key_up - n.start
    if current:
        phrases.append(current)
    return phrases


def _dynamics(notes: list[Note], t0: float, t1: float) -> list[float]:
    sigma = 0.6
    values = []
    steps = int((t1 - t0) / DYN_STEP) + 1
    for i in range(steps):
        t = t0 + i * DYN_STEP
        wsum = vsum = 0.0
        for n in notes:
            d = t - n.start
            if -3 * sigma < d < 3 * sigma + (n.end - n.start):
                w = math.exp(-(max(0.0, d - (n.end - n.start)) if d > 0 else d) ** 2 / (2 * sigma**2))
                wsum += w
                vsum += w * n.velocity / 127
        values.append((vsum / wsum) * min(1.0, wsum) if wsum > 0 else 0.0)
    peak = max(values, default=0) or 1.0
    return [_r(v / peak) for v in values]


def _camera(notes: list[Note], t0: float, t1: float) -> list[dict]:
    times, centers, spans = [], [], []
    lo_prev, hi_prev = (notes[0].pitch, notes[0].pitch) if notes else (60, 72)
    steps = int((t1 - t0) / CAMERA_STEP) + 1
    starts = [n.start for n in notes]
    for i in range(steps):
        t = t0 + i * CAMERA_STEP
        window = [n.pitch for n in notes if n.start < t + CAMERA_LOOKAHEAD and n.end > t - 0.3]
        if not window and starts and t < starts[0]:
            window = [n.pitch for n in notes if n.start < starts[0] + CAMERA_LOOKAHEAD]
        lo, hi = (min(window), max(window)) if window else (lo_prev, hi_prev)
        lo_prev, hi_prev = lo, hi
        span = max(hi - lo + 2 * CAMERA_PAD, CAMERA_MIN_SPAN)
        times.append(t)
        centers.append((lo + hi) / 2)
        spans.append(min(span, 88))
    centers = _smooth(centers, CAMERA_STEP, 0.9)
    spans = _smooth(spans, CAMERA_STEP, 1.2)
    out = []
    for t, c, s in zip(times, centers, spans):
        c = min(max(c, 21 + s / 2), 108 - s / 2)
        out.append({"t": _r(t), "center": _r(c), "span": _r(s)})
    return out


def build_timeline(path: str | Path, selection: Selection = "lead") -> dict:
    path = Path(path)
    parsed = parse_midi(str(path))
    parts = analyse_parts(parsed)
    if not parts:
        raise ValueError("MIDI file contains no notes")

    lead = parts[0]
    included: list[PartScore] = (
        [lead] if selection == "lead" else [p for p in parts if p.role != "DRUMS"]
    )
    tagged = sorted(
        ((n, p) for p in included for n in p.notes), key=lambda np: (np[0].start, np[0].pitch)
    )
    notes = [n for n, _ in tagged]
    first, last = notes[0].start, max(n.end for n in notes)
    trim_start = max(0.0, first - LEAD_IN) if first > LEAD_IN + 1.5 else 0.0
    trim_end = last + TAIL

    phrases = _phrases(notes, parsed)
    phrase_of: dict[int, int] = {}
    for pid, ph in enumerate(phrases):
        for n in ph:
            phrase_of[id(n)] = pid

    note_dicts = []
    note_id: dict[int, int] = {}
    for i, (n, p) in enumerate(tagged):
        note_id[id(n)] = i
        note_dicts.append(
            {
                "id": i,
                "pitch": n.pitch,
                "start": _r(n.start),
                "end": _r(n.end),
                "keyUp": _r(n.key_up),
                "velocity": n.velocity,
                "hand": "R" if p is lead else "L",
                "part": p.key,
                "phraseId": phrase_of[id(n)],
                "track": n.track,
            }
        )

    phrase_dicts, cues = [], []
    for pid, ph in enumerate(phrases):
        peak = max(ph, key=lambda n: (n.velocity, -n.start))
        phrase_dicts.append(
            {
                "id": pid,
                "start": _r(ph[0].start),
                "end": _r(max(n.end for n in ph)),
                "peakVelocity": peak.velocity,
                "peakNoteId": note_id[id(peak)],
            }
        )
        cues.append({"t": _r(ph[0].start), "kind": "phraseStart", "intensity": _r(ph[0].velocity / 127)})
        cues.append(
            {"t": _r(peak.start), "kind": "shockwave", "intensity": _r(peak.velocity / 127), "noteId": note_id[id(peak)]}
        )
    for n in notes:
        if n.velocity >= 110:
            cues.append(
                {"t": _r(n.start), "kind": "flare", "intensity": _r(min(1.0, (n.velocity - 100) / 27)), "noteId": note_id[id(n)]}
            )

    dynamics = _dynamics(notes, trim_start, trim_end)
    peak_i = max(range(len(dynamics)), key=dynamics.__getitem__)
    peak_t = trim_start + peak_i * DYN_STEP
    climax = min(notes, key=lambda n: abs(n.start - peak_t))
    cues.append({"t": _r(climax.start), "kind": "climax", "intensity": 1.0, "noteId": note_id[id(climax)]})
    cues.sort(key=lambda c: (c["t"], c["kind"]))

    _, num, den = parsed.time_signatures[0]
    bpm = 60e6 / parsed.tempo.tempo_at_sec(first)
    pitches = [n.pitch for n in notes]

    return {
        "version": TIMELINE_VERSION,
        "meta": {
            "title": title_from_stem(path.stem),
            "sourceFile": path.name,
            "durationSec": _r(parsed.duration),
            "trimStart": _r(trim_start),
            "trimEnd": _r(trim_end),
            "firstNote": _r(first),
            "lastNote": _r(last),
            "bpm": round(bpm, 2),
            "timeSig": [num, den],
            "key": parsed.key,
            "keyTonicPc": parsed.key_tonic_pc,
            "pitchMin": min(pitches),
            "pitchMax": max(pitches),
            "noteCount": len(notes),
            "selection": selection,
        },
        "parts": [
            {
                "id": p.key,
                "name": p.name,
                "role": p.role,
                "trackIds": p.track_ids,
                "noteCount": len(p.notes),
                "score": p.score,
                "confidence": p.confidence,
                "features": p.features,
                "included": p in included,
            }
            for p in parts
        ],
        "notes": note_dicts,
        "beats": _beats(parsed, trim_start, trim_end),
        "phrases": phrase_dicts,
        "dynamics": {"t0": _r(trim_start), "dt": DYN_STEP, "values": dynamics},
        "camera": _camera(notes, trim_start, trim_end),
        "cues": cues,
        "seed": zlib.crc32(path.read_bytes()),
    }
