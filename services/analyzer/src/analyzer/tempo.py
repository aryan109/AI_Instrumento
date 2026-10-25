"""Beat, metre and bar-1 detection from the notes themselves (plan C6.3b).

A performance recorded on /perform (or any MIDI whose tempo map does not describe the music) is
written at a placeholder 120 BPM, so its bar grid says nothing. Here the grid comes from the playing:

  1. onset envelope at 50 Hz: each onset weighted by velocity, length and (for low notes) the bass
  2. tempo: autocorrelation of the envelope × a prior around 115 BPM (resolves double / half time)
  3. beats: dynamic-programming beat tracking (Ellis 2007) — beats sit on strong onsets and their
     spacing may drift with the player, so a slowing or rushing performance stays on the grid
  4. metre and bar 1: for 3 and 4 beats per bar and every offset, how strong the would-be
     downbeats are (accent) and how much the harmony changes there (chroma novelty)
Every value carries a confidence; the learner can always switch back to the file's own grid.
"""

from __future__ import annotations

import math

from .midi_parse import Note

FS = 50.0  # envelope frames per second
BPM_MIN, BPM_MAX = 50.0, 200.0


def _onsets(notes: list[Note]) -> list[tuple[float, float]]:
    """(time, weight) per onset; notes within 30 ms are one onset (a chord)"""
    out: list[list[float]] = []
    for n in sorted(notes, key=lambda n: n.start):
        w = (0.3 + n.velocity / 127) * (0.6 + min(1.0, n.key_up - n.start)) * (1.6 if n.pitch < 55 else 1.0)
        if out and n.start - out[-1][0] < 0.03:
            out[-1][1] += w * 0.5
        else:
            out.append([n.start, w])
    return [(t, w) for t, w in out]


def _envelope(onsets: list[tuple[float, float]], t0: float, t1: float) -> list[float]:
    n = int((t1 - t0) * FS) + 8
    env = [0.0] * n
    for t, w in onsets:
        c = (t - t0) * FS
        i = int(round(c))
        for k in (-2, -1, 0, 1, 2):
            j = i + k
            if 0 <= j < n:
                env[j] += w * math.exp(-((j - c) ** 2) / 1.2)
    return env


def _tempo(env: list[float]) -> tuple[float, float]:
    """beat period in frames and how clear it is (0–1)"""
    n = len(env)
    mean = sum(env) / n
    x = [v - mean for v in env]
    energy = sum(v * v for v in x) or 1.0
    lo, hi = int(FS * 60 / BPM_MAX), int(FS * 60 / BPM_MIN)
    best, best_s, scores = lo, -1.0, {}
    for lag in range(lo, min(hi, n - 1) + 1):
        ac = sum(x[i] * x[i + lag] for i in range(n - lag)) / energy
        bpm = 60 * FS / lag
        prior = math.exp(-0.5 * (math.log2(bpm / 115) / 1.0) ** 2)  # tempi cluster around 110–120
        s = ac * prior
        scores[lag] = ac
        if s > best_s:
            best, best_s = lag, s
    # parabolic refinement of the peak
    a, b, c = scores.get(best - 1, 0), scores.get(best, 0), scores.get(best + 1, 0)
    den = a - 2 * b + c
    period = best + (0.5 * (a - c) / den if den else 0.0)
    return period, max(0.0, min(1.0, scores.get(best, 0) * 2))


def _track(env: list[float], period: float, tightness: float = 160.0) -> list[int]:
    """Ellis DP: best path of beats through the envelope with spacing close to `period`"""
    n = len(env)
    peak = max(env) or 1.0
    local = [v / peak for v in env]
    score = local[:]
    back = [-1] * n
    lo, hi = int(round(period * 0.6)), int(round(period * 1.6))
    for i in range(n):
        best, arg = -1e9, -1
        for j in range(max(0, i - hi), i - lo + 1):
            d = i - j
            s = score[j] - tightness * (math.log(d / period)) ** 2 / 100
            if s > best:
                best, arg = s, j
        if arg >= 0 and best > 0:
            score[i] = local[i] + best
            back[i] = arg
    # end on the best-scoring frame within the last beat period
    tail = range(max(0, n - int(period * 1.5)), n)
    i = max(tail, key=lambda k: score[k])
    beats = [i]
    while back[i] >= 0:
        i = back[i]
        beats.append(i)
    return beats[::-1]


def _chroma(notes: list[Note], a: float, b: float) -> list[float]:
    c = [0.0] * 12
    for n in notes:
        ov = min(n.key_up, b) - max(n.start, a)
        if ov > 0:
            c[n.pitch % 12] += ov * (1.5 if n.pitch < 55 else 1.0)
    s = math.sqrt(sum(v * v for v in c)) or 1.0
    return [v / s for v in c]


def estimate_grid(notes: list[Note]) -> dict:
    """beats, metre, bar 1 and bars (start, end, beats) from the notes"""
    ons = _onsets(notes)
    t0 = max(0.0, ons[0][0] - 1.0)
    t1 = max(n.key_up for n in notes) + 1.0
    env = _envelope(ons, t0, t1)
    period, clarity = _tempo(env)
    beat_frames = _track(env, period)
    beats = [t0 + f / FS for f in beat_frames]
    # snap each beat to the onset it sits on (sub-frame precision), when one is close
    onset_times = [t for t, _ in ons]
    snapped = []
    for b in beats:
        near = min(onset_times, key=lambda t: abs(t - b))
        snapped.append(near if abs(near - b) < 0.06 else b)
    beats = sorted(set(round(b, 4) for b in snapped))
    if len(beats) < 4:
        spb = period / FS
        beats = [ons[0][0] + k * spb for k in range(int((t1 - ons[0][0]) / spb) + 1)]

    # beat strengths: onset weight near each beat
    strength = []
    for b in beats:
        strength.append(sum(w for t, w in ons if abs(t - b) < 0.07))
    mean_s = sum(strength) / len(strength) or 1.0

    best = None
    for m in (4, 3):
        for o in range(m):
            down = list(range(o, len(beats), m))
            if len(down) < 2:
                continue
            acc = sum(strength[k] for k in down) / len(down) / mean_s
            # harmony changes on the downbeats, compared with changes on other beats
            nov_down, nov_other = [], []
            for k in range(1, len(beats) - 1):
                a = _chroma(notes, beats[k - 1], beats[k])
                bq = _chroma(notes, beats[k], beats[k + 1])
                nov = 1 - sum(x * y for x, y in zip(a, bq))
                (nov_down if (k - o) % m == 0 else nov_other).append(nov)
            nd = sum(nov_down) / len(nov_down) if nov_down else 0
            no = sum(nov_other) / len(nov_other) if nov_other else 0
            score = acc + 2.0 * (nd - no) + (0.05 if m == 4 else 0)  # 4/4 is the commoner metre
            if best is None or score > best[0]:
                best = (score, m, o)
    _, meter, off = best or (0, 4, 0)

    # typical beat length, for extrapolating before the first beat and after the last
    gaps = sorted(b - a for a, b in zip(beats, beats[1:]))
    spb = gaps[len(gaps) // 2] if gaps else period / FS
    # bar 1 = the downbeat at or just before the first note (pickup notes still land in a bar)
    first_note = ons[0][0]
    downs = beats[off::meter]
    while downs and downs[0] > first_note + 0.05:
        downs.insert(0, downs[0] - meter * spb)
    bars: list[tuple[float, float, int]] = []
    for i, d in enumerate(downs):
        if d > t1:
            break
        nxt = downs[i + 1] if i + 1 < len(downs) else d + meter * spb
        bars.append((d, nxt, meter))
    return {
        "bpm": 60 / spb,
        "meter": meter,
        "beats": beats,
        "bars": bars,
        "firstDownbeat": downs[0] if downs else beats[0],
        "confidence": round(max(0.05, min(0.95, 0.4 * clarity + 0.6 * min(1.0, (best[0] if best else 0) / 2.5))), 2),
    }
