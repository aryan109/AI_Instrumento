"""Main Piano Lead extraction.

The legacy keyword classifier (legacy/piano_engine.py `SmartTrackClassifier`) is kept as a
prior, but the decision is made by a musical score per *track group*: tracks sharing a name
and program (e.g. 13 segmented "Studio Grand" phrase tracks) are analysed as one part.
"""

from __future__ import annotations

import bisect
import re
from dataclasses import dataclass

from .midi_parse import Note, ParsedMidi, TrackData

PIANO_KEYWORDS = ["piano", "grand", "keys", "keyboard", "steinway", "yamaha", "upright", "ivory", "rhodes"]
LEAD_KEYWORDS = ["lead", "melody", "vocal", "voice", "solo", "theme", "right hand", "rh"]
GUITAR_KEYWORDS = ["guitar", "strum", "nylon"]
BASS_KEYWORDS = ["bass", "fretless"]
DRUM_KEYWORDS = ["drum", "socal", "percussion", "kit", "hihat", "cymbal", "snare", "kick", "tom"]


@dataclass
class PartScore:
    key: str
    name: str
    track_ids: list[int]
    channel: int
    program: int | None
    role: str
    notes: list[Note]
    features: dict[str, float]
    score: float
    confidence: float = 0.0


def _has(name: str, words: list[str]) -> bool:
    return any(re.search(rf"(^|[^a-z]){re.escape(w)}", name) for w in words)


def _group_tracks(tracks: list[TrackData]) -> dict[str, list[TrackData]]:
    groups: dict[str, list[TrackData]] = {}
    for t in tracks:
        if not t.notes:
            continue
        norm = re.sub(r"[\s_\-]*\d+$", "", t.name.lower()).strip() or f"track {t.index}"
        key = f"{norm}|{t.program}|{9 if 9 in t.channels else 0}"
        groups.setdefault(key, []).append(t)
    return groups


def _skyline_ratio(notes: list[Note], all_notes: list[Note]) -> float:
    """Fraction of this part's onsets that are the highest pitch sounding at that instant."""
    starts = [n.start for n in all_notes]
    hits = 0
    for n in notes:
        lo = bisect.bisect_left(starts, n.start - 2.0)
        hi = bisect.bisect_right(starts, n.start + 0.03)
        top = max(
            (m.pitch for m in all_notes[lo:hi] if m.start <= n.start + 0.03 and m.key_up > n.start + 0.01),
            default=n.pitch,
        )
        hits += n.pitch >= top
    return hits / len(notes)


def _monophony(notes: list[Note]) -> float:
    if len(notes) < 2:
        return 1.0
    overlapping = sum(1 for a, b in zip(notes, notes[1:]) if b.start < a.key_up - 0.03)
    return 1.0 - overlapping / (len(notes) - 1)


def analyse_parts(parsed: ParsedMidi) -> list[PartScore]:
    groups = _group_tracks(parsed.tracks)
    melodic = [n for ts in groups.values() for t in ts if 9 not in t.channels for n in t.notes]
    melodic.sort(key=lambda n: n.start)

    parts: list[PartScore] = []
    for key, ts in groups.items():
        notes = sorted((n for t in ts for n in t.notes), key=lambda n: (n.start, n.pitch))
        name = ts[0].name
        lname = name.lower()
        channel = min(min(t.channels) if t.channels else 0 for t in ts)
        program = ts[0].program
        is_drum = any(9 in t.channels for t in ts) or _has(lname, DRUM_KEYWORDS)

        pitches = [n.pitch for n in notes]
        avg = sum(pitches) / len(pitches)
        span = max(n.end for n in notes) - notes[0].start
        nps = len(notes) / max(span, 1.0)

        if is_drum:
            role = "DRUMS"
        elif _has(lname, GUITAR_KEYWORDS):
            role = "GUITAR"
        elif _has(lname, BASS_KEYWORDS) or avg < 45:
            role = "BASS"
        elif _has(lname, PIANO_KEYWORDS) or (program is not None and program <= 7):
            role = "PIANO"
        else:
            role = "OTHER"

        features = {
            "skyline": 0.0 if is_drum else _skyline_ratio(notes, melodic),
            "monophony": _monophony(notes),
            "register": min(1.0, max(0.0, (avg - 48) / 24)),
            "density": 1.0 - min(1.0, abs(nps - 3.0) / 6.0),
            "avg_pitch": round(avg, 1),
            "notes_per_sec": round(nps, 2),
        }
        prior = 0.0
        if role == "PIANO":
            prior += 0.15
        if _has(lname, LEAD_KEYWORDS):
            prior += 0.2
        if role in ("GUITAR", "BASS"):
            prior -= 0.25
        score = (
            -1.0
            if is_drum
            else 0.38 * features["skyline"]
            + 0.2 * features["monophony"]
            + 0.22 * features["register"]
            + 0.08 * features["density"]
            + prior
        )
        parts.append(
            PartScore(key, name, [t.index for t in ts], channel, program, role, notes, features, round(score, 4))
        )

    parts.sort(key=lambda p: p.score, reverse=True)
    if parts:
        best = parts[0].score
        runner = parts[1].score if len(parts) > 1 else 0.0
        for p in parts:
            p.confidence = round(max(0.0, min(1.0, 0.5 + (p.score - runner if p is parts[0] else p.score - best))), 3)
        if parts[0].score > 0:
            parts[0].role = "PIANO_LEAD"
    return parts
