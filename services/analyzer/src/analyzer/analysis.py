"""Song analysis (plan P5.2): key, chords per bar, repeated sections, mood tags, raga influences.

Everything here is a *candidate* with a confidence. Nothing is presented as certain:
  - key: Krumhansl–Kessler profile correlation (same profiles as the on-device estimate)
  - chords: per-bar chroma matched against triad templates, bass-weighted, with a small key prior
  - sections: repeated bar blocks found on the self-similarity matrix, plus a texture-novelty cue
  - mood: heuristic tags from mode, tempo, energy, register and density
  - raga: scale-similarity "influences" only (always flagged as candidates, never one label)

The result is versioned (ANALYSIS_VERSION) and tied to the source file's hash, so a re-run can be
compared to (and never overwrites) a user's corrections, which the app stores separately.
"""

from __future__ import annotations

import hashlib
import math
from pathlib import Path

from .lead import analyse_parts
from .midi_parse import Note, ParsedMidi, parse_midi
from .tempo import estimate_grid

# analysis-2 (2026-10-26): the melody + key signature decide the key when the accompaniment disagrees
ANALYSIS_VERSION = "analysis-2"

MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
MAJOR_NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
MINOR_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"]
PC_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

CHORD_TYPES = {"maj": (0, 4, 7), "min": (0, 3, 7), "dim": (0, 3, 6)}
CHORD_SUFFIX = {"maj": "", "min": "m", "dim": "dim"}
MAJOR_SCALE = (0, 2, 4, 5, 7, 9, 11)
MINOR_SCALE = (0, 2, 3, 5, 7, 8, 10, 11)  # natural minor + the raised 7th of harmonic-minor V

# Scale skeletons (semitones above Sa). Raga identity also depends on phrasing (pakad, chalan),
# ornaments and vadi/samvadi, which a scale match cannot see; hence "influences", never a verdict.
RAGAS: dict[str, tuple[int, ...]] = {
    "Bilawal": (0, 2, 4, 5, 7, 9, 11),
    "Yaman": (0, 2, 4, 6, 7, 9, 11),
    "Khamaj": (0, 2, 4, 5, 7, 9, 10),
    "Kafi": (0, 2, 3, 5, 7, 9, 10),
    "Asavari": (0, 2, 3, 5, 7, 8, 10),
    "Bhairavi": (0, 1, 3, 5, 7, 8, 10),
    "Bhairav": (0, 1, 4, 5, 7, 8, 11),
    "Todi": (0, 1, 3, 6, 7, 8, 11),
    "Purvi": (0, 1, 4, 6, 7, 8, 11),
    "Marwa": (0, 1, 4, 6, 7, 9, 11),
    "Bhupali": (0, 2, 4, 7, 9),
    "Durga": (0, 2, 5, 7, 9),
    "Malkauns": (0, 3, 5, 8, 10),
}
RAGA_NOTE = (
    "Scale similarity only: a raga is defined by its phrasing, ornaments and emphasis, not just "
    "its notes. Treat these as influences to explore, not an identification."
)


def _r(x: float, nd: int = 3) -> float:
    return round(x, nd)


def _pearson(a: list[float], b: list[float]) -> float:
    ma, mb = sum(a) / len(a), sum(b) / len(b)
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    da = math.sqrt(sum((x - ma) ** 2 for x in a))
    db = math.sqrt(sum((y - mb) ** 2 for y in b))
    return num / (da * db) if da and db else 0.0


def _cos(a: list[float], b: list[float]) -> float:
    num = sum(x * y for x, y in zip(a, b))
    da = math.sqrt(sum(x * x for x in a))
    db = math.sqrt(sum(y * y for y in b))
    return num / (da * db) if da and db else 0.0


def _weight(n: Note) -> float:
    return max(0.05, n.key_up - n.start) * (0.4 + 0.6 * n.velocity / 127)


def pitch_class_histogram(notes: list[Note]) -> list[float]:
    h = [0.0] * 12
    for n in notes:
        h[n.pitch % 12] += _weight(n)
    total = sum(h) or 1.0
    return [x / total for x in h]


def estimate_key(notes: list[Note]) -> dict:
    hist = pitch_class_histogram(notes)
    cands = []
    for t in range(12):
        for mode, prof, names in (("major", MAJOR_PROFILE, MAJOR_NAMES), ("minor", MINOR_PROFILE, MINOR_NAMES)):
            rot = [prof[(i - t) % 12] for i in range(12)]
            cands.append({"tonicPc": t, "mode": mode, "name": f"{names[t]} {mode}", "r": _pearson(hist, rot)})
    cands.sort(key=lambda c: -c["r"])
    margin = cands[0]["r"] - cands[1]["r"]
    conf = max(0.0, min(1.0, margin / 0.15)) * max(0.0, min(1.0, cands[0]["r"] / 0.6))
    top = [{**c, "r": _r(c["r"])} for c in cands[:4]]
    return {"best": top[0], "candidates": top, "confidence": _r(conf, 2)}


# ---------------------------------------------------------------- bars

def bar_grid(parsed: ParsedMidi) -> list[tuple[float, float, int]]:
    """(start, end, beats) per bar, from the tempo map and time signatures, covering every note."""
    tempo = parsed.tempo
    sigs = [(tempo.tick_at_sec(s), num, den) for s, num, den in parsed.time_signatures]
    end_tick = tempo.tick_at_sec(parsed.duration)
    bars: list[tuple[float, float, int]] = []
    for i, (sig_tick, num, den) in enumerate(sigs):
        stop = sigs[i + 1][0] if i + 1 < len(sigs) else end_tick
        length = tempo.tpb * 4 * num / den
        tick = sig_tick
        while tick < stop - 1e-6:
            bars.append((tempo.sec(round(tick)), tempo.sec(round(tick + length)), num))
            tick += length
    return bars or [(0.0, max(parsed.duration, 1.0), 4)]


def _bar_features(notes: list[Note], bars: list[tuple[float, float, int]]) -> list[dict]:
    """Per bar: chroma (duration-overlap weighted), bass chroma, a pitch×eighth onset grid, texture."""
    out = []
    j = 0
    by_start = sorted(notes, key=lambda n: n.start)
    for b0, b1, beats in bars:
        while j < len(by_start) and by_start[j].key_up <= b0:
            j += 1
        chroma = [0.0] * 12
        bass = [0.0] * 12
        slots = beats * 2
        grid = [0.0] * (12 * slots)
        vel, count, pitch_sum, low = 0.0, 0, 0.0, None
        k = j
        span = b1 - b0
        while k < len(by_start) and by_start[k].start < b1:
            n = by_start[k]
            k += 1
            ov = min(n.key_up, b1) - max(n.start, b0)
            if ov <= 1e-4:  # touching the bar line is not sounding in the bar
                continue
            w = ov * (0.5 + n.velocity / 254)
            chroma[n.pitch % 12] += w
            if n.start >= b0 - 1e-6:
                slot = max(0, min(slots - 1, int((n.start - b0) / span * slots + 1e-6)))
                grid[(n.pitch % 12) * slots + slot] += 0.5 + n.velocity / 254
                vel += n.velocity
                count += 1
                pitch_sum += n.pitch
            if low is None or n.pitch < low[0] or (n.pitch == low[0] and w > low[1]):
                low = (n.pitch, w)
        # bass: the lowest sounding notes in the bar (within an octave of the lowest)
        if low is not None:
            k = j
            while k < len(by_start) and by_start[k].start < b1:
                n = by_start[k]
                k += 1
                ov = min(n.key_up, b1) - max(n.start, b0)
                if ov > 1e-4 and n.pitch < low[0] + 7:
                    bass[n.pitch % 12] += ov
        out.append(
            {
                "chroma": chroma,
                "bass": bass,
                "grid": grid,
                "density": count / max(span, 1e-3),
                "velocity": vel / count if count else 0.0,
                "register": pitch_sum / count if count else 0.0,
                "empty": sum(chroma) == 0,
            }
        )
    return out


# ---------------------------------------------------------------- chords

def _chord_name(root: int, quality: str) -> str:
    return PC_NAMES[root] + CHORD_SUFFIX[quality]


def _chord_scores(f: dict, key: dict) -> list[dict]:
    chroma = f["chroma"]
    total = sum(chroma) or 1.0
    c = [x / total for x in chroma]
    bass_total = sum(f["bass"]) or 1.0
    bass = [x / bass_total for x in f["bass"]]
    tonic, mode = key["best"]["tonicPc"], key["best"]["mode"]
    scale = {(tonic + s) % 12 for s in (MAJOR_SCALE if mode == "major" else MINOR_SCALE)}
    key_conf = key["confidence"]
    out = []
    for root in range(12):
        for quality, ivs in CHORD_TYPES.items():
            tones = [(root + i) % 12 for i in ivs]
            tmpl = [0.0] * 12
            for w, pc in zip((1.0, 0.8, 0.8), tones):
                tmpl[pc] = w
            s = _cos(c, tmpl)
            s += 0.25 * bass[root] + 0.08 * (bass[tones[1]] + bass[tones[2]])  # root in the bass
            if all(pc in scale for pc in tones):
                s += 0.04 * key_conf  # mild preference for diatonic chords
            if quality == "dim":
                s -= 0.05  # rarer; needs clear evidence
            out.append({"root": root, "quality": quality, "name": _chord_name(root, quality), "score": s})
    out.sort(key=lambda x: -x["score"])
    return out


def roman_numeral(root: int, quality: str, tonic: int, mode: str) -> str | None:
    scale = MAJOR_SCALE if mode == "major" else (0, 2, 3, 5, 7, 8, 10)
    iv = (root - tonic) % 12
    if mode == "minor" and iv == 11:
        deg = 6
    elif iv in scale:
        deg = scale.index(iv)
    else:
        return None
    numeral = ["I", "II", "III", "IV", "V", "VI", "VII"][deg]
    if mode == "minor" and iv == 11:
        numeral = "VII"
    if quality == "min":
        return numeral.lower()
    if quality == "dim":
        return numeral.lower() + "°"
    return numeral


def estimate_chords(features: list[dict], bars: list[tuple[float, float, int]], key: dict) -> list[dict]:
    out = []
    tonic, mode = key["best"]["tonicPc"], key["best"]["mode"]
    for i, (f, (b0, b1, _)) in enumerate(zip(features, bars)):
        if f["empty"]:
            out.append({"bar": i + 1, "start": _r(b0), "end": _r(b1), "chord": None, "confidence": 0.0, "candidates": []})
            continue
        scores = _chord_scores(f, key)
        best, second = scores[0], scores[1]
        margin = best["score"] - second["score"]
        conf = max(0.05, min(0.95, margin / 0.12 * 0.7 + max(0.0, best["score"] - 0.6) * 0.75))
        cands = [
            {"name": s["name"], "root": s["root"], "quality": s["quality"], "score": _r(s["score"])}
            for s in scores[:3]
        ]
        out.append(
            {
                "bar": i + 1,
                "start": _r(b0),
                "end": _r(b1),
                "chord": {**cands[0], "roman": roman_numeral(best["root"], best["quality"], tonic, mode)},
                "confidence": _r(conf, 2),
                "candidates": cands,
            }
        )
    return out


# ---------------------------------------------------------------- sections

def _bar_vector(f: dict) -> list[float]:
    total = sum(f["chroma"]) or 1.0
    g_total = sum(f["grid"]) or 1.0
    return [x / total for x in f["chroma"]] + [x / g_total * 1.5 for x in f["grid"]]


def self_similarity(features: list[dict]) -> list[list[float]]:
    vecs = [_bar_vector(f) for f in features]
    n = len(vecs)
    s = [[0.0] * n for _ in range(n)]
    for i in range(n):
        for j in range(i, n):
            v = 1.0 if i == j else (0.0 if features[i]["empty"] or features[j]["empty"] else _cos(vecs[i], vecs[j]))
            s[i][j] = s[j][i] = v
    return s


def _repeat_runs(ssm: list[list[float]], thr: float, min_len: int) -> list[tuple[int, int, int]]:
    """Diagonal stripes: (start, lag, length) where bars i.. match bars i+lag.. for length bars."""
    n = len(ssm)
    runs = []
    for lag in range(2, n):
        i = 0
        while i + lag < n:
            if ssm[i][i + lag] >= thr:
                k = i
                while k + lag < n and ssm[k][k + lag] >= thr:
                    k += 1
                if k - i >= min_len and lag >= k - i - 0:  # a run longer than its lag is a loop, kept
                    runs.append((i, lag, k - i))
                i = k
            else:
                i += 1
    return runs


def _texture_novelty(features: list[dict], half: int = 4) -> list[float]:
    """Change in loudness, density and register between the bars before and after each boundary."""
    n = len(features)
    cols = []
    for key in ("velocity", "density", "register"):
        vals = [f[key] for f in features]
        m = sum(vals) / n
        sd = math.sqrt(sum((v - m) ** 2 for v in vals) / n) or 1.0
        cols.append([(v - m) / sd for v in vals])
    nov = [0.0] * (n + 1)
    for b in range(1, n):
        lo, hi = max(0, b - half), min(n, b + half)
        if b - lo < 2 or hi - b < 2:
            continue
        d = 0.0
        for col in cols:
            left = sum(col[lo:b]) / (b - lo)
            right = sum(col[b:hi]) / (hi - b)
            d += (left - right) ** 2
        nov[b] = math.sqrt(d)
    return nov


def _loop_edges(chords: list[str | None], lags: tuple[int, ...] = (2, 4, 8)) -> list[int]:
    """Edges of chord-progression loops: regions where the chord sequence repeats with period `lag`
    for at least two full periods (a verse loop vs a chorus loop is a strong section cue)."""
    n = len(chords)
    edges: list[int] = []
    for lag in lags:
        i = 0
        while i + lag < n:
            if chords[i] is not None and chords[i] == chords[i + lag]:
                k = i
                while k + lag < n and chords[k] is not None and chords[k] == chords[k + lag]:
                    k += 1
                if k - i >= lag:
                    edges += [i, k + lag]
                i = k
            else:
                i += 1
    return edges


def estimate_sections(features: list[dict], bars: list[tuple[float, float, int]], chord_names: list[str | None] | None = None) -> dict:
    n = len(features)
    if n < 4:
        return {"sections": [{"label": "A", "startBar": 1, "endBar": n, "start": _r(bars[0][0]), "end": _r(bars[-1][1]), "confidence": 0.2}], "boundaries": []}
    ssm = self_similarity(features)
    runs = _repeat_runs(ssm, 0.86, max(2, min(4, n // 8)))
    score = [0.0] * (n + 1)
    for start, lag, length in runs:
        for b in (start, start + length, start + lag, start + lag + length):
            if 0 < b < n:
                score[b] += length
    peak = max(score) or 1.0
    rep = [s / peak for s in score]
    loop = [0.0] * (n + 1)
    for b in _loop_edges(chord_names or [None] * n):
        if 0 < b < n:
            loop[b] = 0.5

    def mirrored_ok(b: int) -> bool:
        """A loop edge inside a repeated block must recur at the same place in the other copy."""
        for start, lag, length in runs:
            for a0, other in ((start, start + lag), (start + lag, start)):
                if a0 + 1 < b < a0 + length - 1:
                    m = b - a0 + other
                    if not any(0 <= m + d <= n and (loop[m + d] or rep[m + d]) for d in (-1, 0, 1)):
                        return False
        return True

    loop = [v if v == 0 or mirrored_ok(b) else 0.0 for b, v in enumerate(loop)]
    nov = _texture_novelty(features)
    npeak = max(nov) or 1.0
    # texture change only breaks ties between nearby candidates; it never creates a boundary alone
    combined = [rep[b] + loop[b] + 0.15 * nov[b] / npeak for b in range(n + 1)]
    cand = sorted((b for b in range(1, n) if rep[b] + loop[b] >= 0.3), key=lambda b: -combined[b])
    chosen: list[int] = []
    for b in cand:
        if all(abs(b - c) >= 2 for c in chosen):
            chosen.append(b)
    chosen.sort()
    edges = [0, *chosen, n]
    segs = [(edges[i], edges[i + 1]) for i in range(len(edges) - 1)]

    # label: segments that match bar-for-bar share a letter
    vecs = [_bar_vector(f) for f in features]

    def seg_sim(a: tuple[int, int], b: tuple[int, int]) -> float:
        la, lb = a[1] - a[0], b[1] - b[0]
        m = min(la, lb)
        if m == 0 or max(la, lb) > 1.6 * m:
            return 0.0
        # best alignment of the shorter inside the longer
        short, long_ = (a, b) if la <= lb else (b, a)
        best = 0.0
        for off in range(0, (long_[1] - long_[0]) - m + 1):
            best = max(best, sum(_cos(vecs[short[0] + k], vecs[long_[0] + off + k]) for k in range(m)) / m)
        return best

    labels: list[str] = []
    reps: list[tuple[int, int]] = []
    confs: list[float] = []
    for s in segs:
        best, best_sim = None, 0.0
        for li, r in enumerate(reps):
            sim = seg_sim(s, r)
            if sim > best_sim:
                best, best_sim = li, sim
        if best is not None and best_sim >= 0.8:
            labels.append(chr(ord("A") + best))
            confs.append(min(0.9, best_sim))
        else:
            reps.append(s)
            labels.append(chr(ord("A") + len(reps) - 1) if len(reps) <= 26 else "?")
            confs.append(0.5)
    sections = []
    for (a, b), lab, conf in zip(segs, labels, confs):
        strength = (combined[a] if a > 0 else 1.0) * 0.5 + (combined[b] if b < n else 1.0) * 0.5
        sections.append(
            {
                "label": lab,
                "startBar": a + 1,
                "endBar": b,
                "start": _r(bars[a][0]),
                "end": _r(bars[b - 1][1]),
                "confidence": _r(min(0.9, 0.5 * conf + 0.5 * min(1.0, strength)), 2),
            }
        )
    return {"sections": sections, "boundaries": [b + 1 for b in chosen]}


# ---------------------------------------------------------------- motifs

MOTIF_MIN_NOTES = 5


def _skyline(notes: list[Note]) -> list[Note]:
    """The top voice: the highest note of each onset (chords within 30 ms count as one onset)."""
    out: list[Note] = []
    for n in sorted(notes, key=lambda n: (n.start, -n.pitch)):
        if out and n.start - out[-1].start < 0.03:
            continue
        out.append(n)
    return out


def find_motifs(notes: list[Note], bars: list[tuple[float, float, int]], beat_sec: float, limit: int = 5) -> list[dict]:
    """Repeated melodic figures in the top voice: the same intervals and rhythm, at any pitch.
    Occurrences never overlap; a figure inside a longer repeated one is not listed again."""
    mel = _skyline(notes)
    if len(mel) < MOTIF_MIN_NOTES * 2:
        return []
    # one token per note: (interval to the next note, inter-onset interval in quarter-beat steps)
    toks = []
    for a, b in zip(mel, mel[1:]):
        toks.append((b.pitch - a.pitch, round((b.start - a.start) / beat_sec * 4)))
    n = MOTIF_MIN_NOTES - 1  # tokens per window
    windows: dict[tuple, list[int]] = {}
    for i in range(len(toks) - n + 1):
        windows.setdefault(tuple(toks[i : i + n]), []).append(i)
    def bar_of(t: float) -> int:
        return next((k + 1 for k, (b0, b1, _) in enumerate(bars) if b0 - 1e-6 <= t < b1), len(bars))

    found: list[dict] = []
    covered: set[tuple[int, int]] = set()
    starts_sorted = sorted((occ for occ in windows.values() if len(occ) >= 2), key=lambda o: (-len(o), o[0]))
    for occ in starts_sorted:
        # keep non-overlapping occurrences
        keep = []
        for i in occ:
            if not keep or i >= keep[-1] + n + 1:
                keep.append(i)
        if len(keep) < 2:
            continue
        # extend while every occurrence continues the same way
        length = n
        while all(i + length < len(toks) for i in keep) and len({toks[i + length] for i in keep}) == 1 and all(keep[k] + length + 1 < keep[k + 1] for k in range(len(keep) - 1)):
            length += 1
        if any(c[0] <= keep[0] and keep[0] + length <= c[1] for c in covered):
            continue
        covered.add((keep[0], keep[0] + length))
        notes_in = length + 1
        transposed = len({mel[i].pitch for i in keep}) > 1
        found.append(
            {
                "notes": notes_in,
                "occurrences": [{"start": _r(mel[i].start), "bar": bar_of(mel[i].start), "pitch": mel[i].pitch} for i in keep],
                "transposed": transposed,
                "confidence": _r(min(0.9, 0.35 + 0.04 * notes_in + 0.08 * (len(keep) - 2)), 2),
            }
        )
    found.sort(key=lambda m: (-(m["notes"] * len(m["occurrences"])), m["occurrences"][0]["start"]))
    return found[:limit]


# ---------------------------------------------------------------- mood

def estimate_mood(notes: list[Note], key: dict, bpm: float, features: list[dict]) -> list[dict]:
    vel = sum(n.velocity for n in notes) / len(notes)
    dens = [f["density"] for f in features if not f["empty"]] or [0.0]
    density = sum(dens) / len(dens)
    register = sum(n.pitch for n in notes) / len(notes)
    minor = key["best"]["mode"] == "minor"
    kc = key["confidence"]
    tags = []

    def tag(name: str, conf: float, why: str) -> None:
        if conf >= 0.25:
            tags.append({"tag": name, "confidence": _r(min(0.85, conf), 2), "evidence": why})

    fast, slow = (bpm - 100) / 40, (90 - bpm) / 30
    loud, soft = (vel - 85) / 30, (75 - vel) / 25
    busy = max(-0.15, min(0.15, 0.05 * (density - 3)))
    tag("energetic", 0.3 + 0.3 * fast + 0.3 * loud + busy, f"{bpm:.0f} BPM, average velocity {vel:.0f}, {density:.1f} notes/s")
    tag("calm", 0.3 + 0.3 * slow + 0.3 * soft - busy, f"{bpm:.0f} BPM, average velocity {vel:.0f}, {density:.1f} notes/s")
    tag("bright", (0.45 if not minor else 0.1) * (0.5 + kc) + 0.1 * (register - 64) / 12, "major key" if not minor else "high register")
    tag("melancholic", (0.45 if minor else 0.05) * (0.5 + kc) + 0.2 * slow, "minor key" if minor else "slow tempo")
    tag("majestic", 0.25 * (not minor) + 0.25 * loud + 0.15 * slow + 0.1 * (register < 64), "strong dynamics, unhurried tempo")
    tag("tender", 0.3 * soft + 0.2 * slow + 0.1 * (register >= 64), "soft dynamics")
    tags.sort(key=lambda t: -t["confidence"])
    return tags[:3]


# ---------------------------------------------------------------- raga

def drone_tracks(parsed: ParsedMidi) -> set[int]:
    """Tracks that only hold one or two pitch classes in long notes (tanpura / shruti box / pedal)."""
    out = set()
    for t in parsed.tracks:
        if len(t.notes) < 2:
            continue
        pcs = {n.pitch % 12 for n in t.notes}
        durs = sorted(n.key_up - n.start for n in t.notes)
        if len(pcs) <= 2 and durs[len(durs) // 2] >= 2.0:
            out.add(t.index)
    return out


def estimate_raga(notes: list[Note], drone: list[Note] | None = None, key: dict | None = None) -> dict:
    """`notes` is the melody/harmony; `drone` notes only vote for Sa, they are not part of the scale."""
    hist = pitch_class_histogram(notes)
    # Sa evidence: a drone, long low notes, the last and first notes, and overall weight
    sa_ev = [0.0] * 12
    for n in drone or []:
        sa_ev[n.pitch % 12] += _weight(n) * (3 if n.pitch % 12 == min(drone, key=lambda d: d.pitch).pitch % 12 else 1)
    for n in notes:
        if n.pitch < 60:
            sa_ev[n.pitch % 12] += _weight(n) * 2
    ordered = sorted(notes, key=lambda n: n.start)
    if ordered:
        sa_ev[ordered[-1].pitch % 12] += 0.1 * sum(sa_ev) / 12 + 0.02
        sa_ev[ordered[0].pitch % 12] += 0.1 * sum(sa_ev) / 12 + 0.02
    sa_total = sum(sa_ev) or 1.0
    sa_ev = [0.6 * x / sa_total + 0.4 * h for x, h in zip(sa_ev, hist)]
    if key is not None:  # in a tonal song the tonic is the likeliest Sa
        sa_ev[key["best"]["tonicPc"]] += 0.25 * key["confidence"]
    used = {pc for pc in range(12) if hist[pc] >= 0.025}
    cands = []
    for sa in range(12):
        rel = {(pc - sa) % 12 for pc in used}
        for name, scale in RAGAS.items():
            sset = set(scale)
            jac = len(rel & sset) / len(rel | sset)
            # weight inside the scale vs outside it
            inside = sum(hist[(sa + s) % 12] for s in scale)
            score = 0.55 * jac + 0.25 * inside + 0.6 * sa_ev[sa] + 0.15 * hist[(sa + 7) % 12] * (7 in sset)
            cands.append({"raga": name, "saPc": sa, "sa": PC_NAMES[sa], "score": score, "match": jac})
    cands.sort(key=lambda c: -c["score"])
    top, seen = [], set()
    for c in cands:  # one entry per raga, at its best Sa
        if c["raga"] not in seen:
            seen.add(c["raga"])
            top.append(c)
        if len(top) == 3:
            break
    best = top[0]
    margin = best["score"] - top[1]["score"]
    # deliberately capped: scale evidence alone never makes a confident raga call
    conf = min(0.6, max(0.05, best["match"] * 0.4 + margin * 2))
    return {
        "candidate": True,
        "note": RAGA_NOTE,
        "confidence": _r(conf, 2),
        "influences": [
            {"raga": c["raga"], "sa": c["sa"], "saPc": c["saPc"], "scaleMatch": _r(c["match"], 2), "score": _r(c["score"])}
            for c in top
        ],
    }


# ---------------------------------------------------------------- entry point

def _dedupe(notes: list[Note]) -> list[Note]:
    """Identical copies of a part (a common export artefact) must vote once, not once per copy."""
    seen: set[tuple[int, int, int]] = set()
    out = []
    for n in sorted(notes, key=lambda n: (n.start, n.pitch)):
        k = (n.pitch, round(n.start * 1000), round(n.key_up * 1000))
        if k not in seen:
            seen.add(k)
            out.append(n)
    return out


_PC = {"C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11, "Cb": 11}


def file_key(name: str | None) -> tuple[int, str] | None:
    """the file's key signature ("C#", "Bbm") as (tonic pitch class, mode)"""
    if not name:
        return None
    minor = name.endswith("m")
    pc = _PC.get(name[:-1] if minor else name)
    return None if pc is None else (pc, "minor" if minor else "major")


def analyse(path: str | Path, selection: str = "all", grid: str = "file") -> dict:
    """`selection` matches the lesson: "lead" analyses the lead part, "all" every pitched part.
    `grid`: "file" uses the file's tempo map and time signature; "estimate" finds the beats, metre
    and bar 1 from the playing (a recorded performance carries only a placeholder 120 BPM)."""
    path = Path(path)
    data = path.read_bytes()
    parsed = parse_midi(str(path))
    parts = [p for p in analyse_parts(parsed) if p.role != "DRUMS"]
    if not parts:
        raise ValueError("MIDI file contains no pitched notes")
    drones = drone_tracks(parsed)
    picked = parts[:1] if selection == "lead" else parts
    track_ids = {t for p in picked for t in p.track_ids}
    notes = _dedupe([n for p in picked for n in p.notes if n.track not in drones])
    drone_notes = [n for t in parsed.tracks if t.index in drones and t.index in track_ids for n in t.notes]
    if not notes:
        raise ValueError("MIDI file contains no pitched notes")
    key = estimate_key(notes)
    if selection != "lead" and len(parts) > 1:
        # the melody can sit in a different key from the accompaniment (or the file mixes sources):
        # say so instead of silently picking one
        lead_key = estimate_key(_dedupe(list(parts[0].notes)))
        lb, ab = lead_key["best"], key["best"]
        if (lb["tonicPc"], lb["mode"]) != (ab["tonicPc"], ab["mode"]) and lead_key["confidence"] >= 0.3:
            conflict = {"lead": lb, "leadConfidence": lead_key["confidence"], "accompaniment": ab, "accompanimentConfidence": key["confidence"]}
            if file_key(parsed.key) == (lb["tonicPc"], lb["mode"]):
                # the melody and the file's own key signature agree: that is the song's key; the
                # accompaniment playing in another key is reported, not taken as the key (KI-025)
                key = {**lead_key, "confidence": _r(min(0.75, lead_key["confidence"]), 2), "conflict": {**conflict, "resolvedBy": "fileKey"}}
            else:
                key = {**key, "confidence": _r(min(key["confidence"], 0.35), 2), "conflict": conflict}
    est = estimate_grid(notes) if grid == "estimate" else None
    bars = est["bars"] if est else bar_grid(parsed)
    feats = _bar_features(notes, bars)
    chords = estimate_chords(feats, bars, key)
    sections = estimate_sections(feats, bars, [c["chord"]["name"] if c["chord"] else None for c in chords])
    first = min(n.start for n in notes)
    bpm = est["bpm"] if est else 60e6 / parsed.tempo.tempo_at_sec(first)
    _, num, den = parsed.time_signatures[0]
    if est:
        num, den = est["meter"], 4
    return {
        "version": ANALYSIS_VERSION,
        "sourceHash": hashlib.sha256(data).hexdigest()[:16],
        "sourceFile": path.name,
        "selection": "lead" if selection == "lead" else "all",
        "key": key,
        "fileKey": parsed.key,
        "grid": "estimate" if est else "file",
        "meter": {
            "numerator": num,
            "denominator": den,
            "fromFile": parsed.time_signature_from_file and not est,
            "confidence": est["confidence"] if est else (0.95 if parsed.time_signature_from_file else 0.4),
        },
        **({"beats": [_r(b) for b in est["beats"]], "tempoConfidence": est["confidence"]} if est else {}),
        "bpm": _r(bpm, 2),
        "bars": [{"bar": i + 1, "start": _r(b0), "end": _r(b1)} for i, (b0, b1, _) in enumerate(bars)],
        "chords": chords,
        "sections": sections["sections"],
        "motifs": find_motifs(notes, bars, 60 / bpm if bpm > 0 else 0.5),
        "mood": estimate_mood(notes, key, bpm, feats),
        "raga": estimate_raga(notes, drone_notes, key),
    }
