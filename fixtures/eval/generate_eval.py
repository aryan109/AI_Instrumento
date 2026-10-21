"""Labelled evaluation set for song analysis (plan P5.1 / P5.2).

Writes fixtures/eval/<name>.mid plus labels.json with, per song: key, meter, tempo, the chord of
every bar (root pitch class + quality) and the section layout (label + bar range). Songs are
generated from a fixed seed, so the set and its labels are reproducible:

    uv run --project services/analyzer python fixtures/eval/generate_eval.py

32 tonal songs (all 12 tonics, major and minor, 4/4 and 3/4, several forms) + 8 raga-scale
melodies (for the "candidate influences" check; they carry a raga label, not a key label).
"""

from __future__ import annotations

import json
import random
from pathlib import Path

import mido

HERE = Path(__file__).resolve().parent
TPB = 480

MAJOR = [0, 2, 4, 5, 7, 9, 11]
MINOR = [0, 2, 3, 5, 7, 8, 10]  # natural minor; cadences use the raised 7th (harmonic minor V)
# diatonic triads by scale degree: (degree, quality)
MAJOR_CHORDS = {"I": (0, "maj"), "ii": (1, "min"), "iii": (2, "min"), "IV": (3, "maj"), "V": (4, "maj"), "vi": (5, "min")}
MINOR_CHORDS = {"i": (0, "min"), "iv": (3, "min"), "V": (4, "maj"), "VI": (5, "maj"), "III": (2, "maj"), "VII": (6, "maj")}
MAJOR_PROGS = [["I", "V", "vi", "IV"], ["I", "IV", "V", "I"], ["vi", "IV", "I", "V"], ["I", "vi", "ii", "V"], ["IV", "I", "V", "vi"]]
MINOR_PROGS = [["i", "VI", "III", "VII"], ["i", "iv", "V", "i"], ["i", "VII", "VI", "V"], ["iv", "i", "V", "i"], ["VI", "VII", "i", "i"]]
FORMS = [["A", "A", "B", "A"], ["A", "B", "A", "B"], ["I", "A", "B", "A", "O"], ["A", "B", "B", "A"]]

RAGAS = {
    # name: scale (semitones from Sa); "candidate influence" ground truth
    "Yaman": [0, 2, 4, 6, 7, 9, 11],
    "Bhairav": [0, 1, 4, 5, 7, 8, 11],
    "Kafi": [0, 2, 3, 5, 7, 9, 10],
    "Bhupali": [0, 2, 4, 7, 9],
    "Malkauns": [0, 3, 5, 8, 10],
    "Bhairavi": [0, 1, 3, 5, 7, 8, 10],
    "Khamaj": [0, 2, 4, 5, 7, 9, 10],
    "Todi": [0, 1, 3, 6, 7, 8, 11],
}


def chord_pcs(tonic: int, mode: str, roman: str) -> tuple[int, str, list[int]]:
    table = MAJOR_CHORDS if mode == "major" else MINOR_CHORDS
    scale = MAJOR if mode == "major" else MINOR
    deg, quality = table[roman]
    root = (tonic + scale[deg]) % 12
    third = 4 if quality == "maj" else 3
    return root, quality, [root, (root + third) % 12, (root + 7) % 12]


def song(idx: int, rng: random.Random) -> tuple[mido.MidiFile, dict]:
    tonic = idx % 12
    # alternate modes, shifted every 12 songs, so each tonic appears in both major and minor
    mode = "minor" if (idx + idx // 12) % 2 else "major"
    meter = 3 if idx % 5 == 4 else 4
    bpm = rng.choice([84, 96, 108, 120, 132])
    form = FORMS[idx % len(FORMS)]
    progs = MAJOR_PROGS if mode == "major" else MINOR_PROGS
    sec_prog = {"A": rng.choice(progs), "B": rng.choice(progs), "I": progs[0][:2] * 1, "O": progs[1][-2:]}
    while sec_prog["B"] == sec_prog["A"]:
        sec_prog["B"] = rng.choice(progs)
    scale = MAJOR if mode == "major" else MINOR
    bar_ticks = TPB * meter

    rh: list[tuple[int, int, int, int]] = []  # (pitch, start, length, velocity)
    lh: list[tuple[int, int, int, int]] = []
    bars: list[dict] = []
    sections: list[dict] = []
    bar = 0
    # each section's melody is generated once and repeated, so repeats really repeat (self-similarity)
    motif_cache: dict[str, list[list[tuple[int, int, int]]]] = {}
    for label in form:
        prog = sec_prog[label]
        reps = 2 if label in "AB" else 1
        start_bar = bar
        if label not in motif_cache:
            motif = []
            for roman in prog * reps:
                _, _, pcs = chord_pcs(tonic, mode, roman)
                beat_notes = []
                for b in range(meter):
                    on_chord = b == 0 or rng.random() < 0.55
                    pc = rng.choice(pcs) if on_chord else (tonic + rng.choice(scale)) % 12
                    pitch = 60 + ((pc - 60) % 12)
                    if pitch < 64:
                        pitch += 12
                    vel = 92 if b == 0 else rng.choice([70, 78, 84])
                    beat_notes.append((pitch, b, vel))
                motif.append(beat_notes)
            motif_cache[label] = motif
        for k, roman in enumerate(prog * reps):
            root, quality, pcs = chord_pcs(tonic, mode, roman)
            t = bar * bar_ticks
            for pitch, b, vel in motif_cache[label][k]:
                rh.append((pitch, t + b * TPB, TPB - 40, vel + (8 if label == "B" else 0)))
            low = 48 + ((root - 48) % 12)
            for pc in sorted(pcs, key=lambda p: (p - root) % 12):
                lh.append((low + ((pc - root) % 12), t, bar_ticks - 60, 64))
            bars.append({"bar": bar + 1, "root": root, "quality": quality, "roman": roman})
            bar += 1
        sections.append({"label": label, "startBar": start_bar + 1, "endBar": bar})

    def track(name: str, notes: list[tuple[int, int, int, int]], ch: int, meta: bool) -> mido.MidiTrack:
        ev = []
        if meta:
            ev += [(0, mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(bpm))), (0, mido.MetaMessage("time_signature", numerator=meter, denominator=4))]
        for p, s, l, v in notes:
            ev.append((s, mido.Message("note_on", note=p, velocity=v, channel=ch)))
            ev.append((s + l, mido.Message("note_off", note=p, velocity=0, channel=ch)))
        ev.sort(key=lambda e: (e[0], 0 if e[1].type == "note_off" else 1))
        t = mido.MidiTrack()
        t.append(mido.MetaMessage("track_name", name=name, time=0))
        last = 0
        for tick, m in ev:
            t.append(m.copy(time=tick - last))
            last = tick
        t.append(mido.MetaMessage("end_of_track", time=0))
        return t

    mid = mido.MidiFile(type=1, ticks_per_beat=TPB)
    mid.tracks += [track("Melody", rh, 0, True), track("Piano Left Hand", lh, 1, False)]
    label = {
        "kind": "tonal",
        "key": {"tonicPc": tonic, "mode": mode},
        "meter": [meter, 4],
        "bpm": bpm,
        "bars": bars,
        "sections": sections,
    }
    return mid, label


def raga_song(name: str, scale: list[int], rng: random.Random) -> tuple[mido.MidiFile, dict]:
    sa = 61  # C#4, a common harmonium "Sa"
    notes = []
    t = 0
    # aroha / avaroha phrases plus a short wandering melody, with a Sa drone (tanpura-like)
    phrase = scale + [12] + list(reversed(scale))
    for _ in range(3):
        for deg in phrase:
            notes.append((sa + deg, t, TPB - 30, 80))
            t += TPB
        for _ in range(16):
            deg = rng.choice(scale + [12])
            notes.append((sa + deg, t, TPB // 2 - 20, 76))
            t += TPB // 2
    drone = [(sa - 12, s, TPB * 8 - 10, 50) for s in range(0, t, TPB * 8)] + [(sa - 5, s, TPB * 8 - 10, 44) for s in range(0, t, TPB * 8)]
    mid = mido.MidiFile(type=1, ticks_per_beat=TPB)
    for tn, ns, ch, meta in (("Melody", notes, 0, True), ("Tanpura", drone, 1, False)):
        ev = [(0, mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(80)))] if meta else []
        for p, s, l, v in ns:
            ev.append((s, mido.Message("note_on", note=p, velocity=v, channel=ch)))
            ev.append((s + l, mido.Message("note_off", note=p, velocity=0, channel=ch)))
        ev.sort(key=lambda e: (e[0], 0 if e[1].type == "note_off" else 1))
        trk = mido.MidiTrack()
        trk.append(mido.MetaMessage("track_name", name=tn, time=0))
        last = 0
        for tick, m in ev:
            trk.append(m.copy(time=tick - last))
            last = tick
        trk.append(mido.MetaMessage("end_of_track", time=0))
        mid.tracks.append(trk)
    return mid, {"kind": "raga", "raga": name, "saPc": sa % 12}


def main() -> None:
    rng = random.Random(20261021)
    labels = {}
    for i in range(32):
        mid, lab = song(i, rng)
        name = f"tonal_{i:02d}"
        mid.save(str(HERE / f"{name}.mid"))
        labels[name] = lab
    for name, scale in RAGAS.items():
        mid, lab = raga_song(name, scale, rng)
        fname = f"raga_{name.lower()}"
        mid.save(str(HERE / f"{fname}.mid"))
        labels[fname] = lab
    (HERE / "labels.json").write_text(json.dumps(labels, indent=1) + "\n", encoding="utf-8")
    print(f"{len(labels)} labelled files")


if __name__ == "__main__":
    main()
