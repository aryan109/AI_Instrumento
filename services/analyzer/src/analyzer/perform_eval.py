"""Beat / metre / chord detection on *played* music (plan C6.3b evaluation).

Every labelled tonal song in fixtures/eval is re-played as a human would: a random tempo
(66–144 BPM), a slow drift (±4 %), timing scatter (σ 12 ms) and uneven velocities, then written the
way /perform saves a take — one track, a placeholder 120 BPM and 4/4. The analysis with
grid="estimate" must find the tempo, the metre, bar 1 and the chords again.

    uv run python -m analyzer.perform_eval      # writes evidence/phase-C6/perform-eval.json
"""

from __future__ import annotations

import json
import math
import random
import sys
import tempfile
from pathlib import Path

import mido

from .analysis import analyse

ROOT = Path(__file__).resolve().parents[4]
EVAL = ROOT / "fixtures" / "eval"


def perform(src: Path, out: Path, rng: random.Random) -> float:
    """re-play `src` like a person; returns the true average BPM"""
    mid = mido.MidiFile(str(src))
    tpb = mid.ticks_per_beat
    notes = []
    for tr in mid.tracks:
        t = 0
        on: dict[int, tuple[int, int]] = {}
        for m in tr:
            t += m.time
            if m.type == "note_on" and m.velocity > 0:
                on[m.note] = (t, m.velocity)
            elif m.type in ("note_off", "note_on") and m.note in on:
                s, v = on.pop(m.note)
                notes.append((s / tpb, t / tpb, m.note, v))
    bpm = rng.choice([66, 72, 80, 88, 96, 104, 112, 120, 132, 144])
    spb = 60 / bpm
    drift_period = rng.uniform(20, 40)

    def sec(beat: float) -> float:
        # integrate a slowly drifting tempo: seconds = ∫ spb · (1 + 0.04 sin) d(beat)
        base = beat * spb
        return base + 0.04 * spb * drift_period / (2 * math.pi * spb) * (1 - math.cos(2 * math.pi * base / drift_period)) * spb

    out_ticks = 480
    events = []
    for b0, b1, p, v in notes:
        s0 = max(0.0, sec(b0) + rng.gauss(0, 0.012))
        s1 = max(s0 + 0.05, sec(b1) - 0.03 + rng.gauss(0, 0.012))
        vel = max(20, min(127, int(v + rng.gauss(0, 8))))
        # written at 120 BPM like the recorder: 1 s = 960 ticks
        events.append((round(s0 * 960), mido.Message("note_on", note=p, velocity=vel)))
        events.append((round(s1 * 960), mido.Message("note_off", note=p, velocity=0)))
    events.sort(key=lambda e: (e[0], 0 if e[1].type == "note_off" else 1))
    trk = mido.MidiTrack([mido.MetaMessage("track_name", name="Performance", time=0), mido.MetaMessage("set_tempo", tempo=500000, time=0), mido.MetaMessage("time_signature", numerator=4, denominator=4, time=0)])
    last = 0
    for tick, m in events:
        trk.append(m.copy(time=tick - last))
        last = tick
    out_mid = mido.MidiFile(type=0, ticks_per_beat=out_ticks)
    out_mid.tracks.append(trk)
    out_mid.save(str(out))
    return bpm


def run(limit: int | None = None) -> dict:
    labels = json.loads((EVAL / "labels.json").read_text(encoding="utf-8"))
    rng = random.Random(20261025)
    rows = []
    with tempfile.TemporaryDirectory() as d:
        for name, lab in labels.items():
            if lab["kind"] != "tonal":
                continue
            if limit is not None and len(rows) >= limit:
                break
            out = Path(d) / f"{name}_played.mid"
            bpm = perform(EVAL / f"{name}.mid", out, rng)
            a = analyse(out, "all", grid="estimate")
            by_bar = {c["bar"]: c for c in a["chords"]}
            hits = sum(1 for b in lab["bars"] if (by_bar.get(b["bar"], {}).get("chord") or {}).get("root") == b["root"] and (by_bar.get(b["bar"], {}).get("chord") or {}).get("quality") == b["quality"])
            rows.append(
                {
                    "name": name,
                    "bpm": bpm,
                    "found": round(a["bpm"], 1),
                    "tempoOk": abs(a["bpm"] - bpm) / bpm < 0.05,
                    "meter": lab["meter"][0],
                    "meterFound": a["meter"]["numerator"],
                    "chordAcc": round(hits / len(lab["bars"]), 3),
                    "confidence": a.get("tempoConfidence"),
                }
            )
    n = len(rows)
    return {
        "songs": n,
        "tempoWithin5pct": round(sum(r["tempoOk"] for r in rows) / n, 3),
        "meterAccuracy": round(sum(r["meter"] == r["meterFound"] for r in rows) / n, 3),
        "chordAccuracyByBar": round(sum(r["chordAcc"] for r in rows) / n, 3),
        "rows": rows,
    }


def main() -> None:
    r = run()
    out = ROOT / "evidence" / "phase-C6" / "perform-eval.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(r, indent=1) + "\n", encoding="utf-8")
    json.dump({k: v for k, v in r.items() if k != "rows"}, sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    main()
