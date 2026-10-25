"""Draft transcription (plan C6.5, the research gate's baseline): a recording of a single melody line
(voice, flute, one piano hand, a guitar lead) → notes. CPU only, no model download:

  1. pitch per 10 ms frame with YIN (de Cheveigné & Kawahara 2002): the cumulative-mean-normalised
     difference function, absolute threshold, parabolic refinement; a frame is unvoiced when its
     aperiodicity is high or it is quiet
  2. onsets from the rise of the frame energy (log, half-wave rectified) and from pitch changes
  3. notes: runs of voiced frames with a steady MIDI pitch (median), split at onsets, merged
     across short dropouts, at least 60 ms long; velocity from the run's loudness

The result is always labelled a *draft* (`gate`): it may feed scoring only when the evaluation
(transcribe_eval.py) passes the agreed note-F1 threshold for that kind of recording.
"""

from __future__ import annotations

import io
import wave

import numpy as np

HOP = 0.01  # seconds per frame
FMIN, FMAX = 55.0, 1760.0  # A1 … A6
GATE_NOTE_F1 = 0.90
ONSET_RISE_DB = 4.0  # dB over the quietest of the last 40 ms


def read_wav(data: bytes) -> tuple[np.ndarray, int]:
    """mono float32 samples and the sample rate from a PCM WAV (8/16/24/32-bit)"""
    with wave.open(io.BytesIO(data)) as w:
        sr, ch, width, n = w.getframerate(), w.getnchannels(), w.getsampwidth(), w.getnframes()
        raw = w.readframes(n)
    if width == 1:
        x = (np.frombuffer(raw, np.uint8).astype(np.float32) - 128) / 128
    elif width == 2:
        x = np.frombuffer(raw, "<i2").astype(np.float32) / 32768
    elif width == 3:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3)
        v = (b[:, 0].astype(np.int32) | (b[:, 1].astype(np.int32) << 8) | (b[:, 2].astype(np.int32) << 16))
        v = np.where(v >= 1 << 23, v - (1 << 24), v)
        x = v.astype(np.float32) / (1 << 23)
    else:
        x = np.frombuffer(raw, "<i4").astype(np.float32) / (1 << 31)
    if ch > 1:
        x = x.reshape(-1, ch).mean(axis=1)
    return x, sr


def write_wav(x: np.ndarray, sr: int) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
    return buf.getvalue()


def _resample(x: np.ndarray, sr: int, to: int) -> np.ndarray:
    if sr == to:
        return x
    t = np.arange(int(len(x) * to / sr)) * (sr / to)
    return np.interp(t, np.arange(len(x)), x).astype(np.float32)


def yin(x: np.ndarray, sr: int, threshold: float = 0.15) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """f0 (Hz, 0 = unvoiced), aperiodicity and RMS per HOP frame"""
    hop = int(sr * HOP)
    tau_min, tau_max = int(sr / FMAX), int(sr / FMIN)
    win = tau_max + int(0.025 * sr)
    n = max(0, (len(x) - win - tau_max) // hop)
    f0 = np.zeros(n)
    ap = np.ones(n)
    rms = np.zeros(n)
    taus = np.arange(1, tau_max + 1)
    for i in range(n):
        a = i * hop
        frame = x[a : a + win + tau_max]
        seg = frame[:win]
        c = a + win // 2
        short = x[max(0, c - sr // 100) : c + sr // 100]  # 20 ms around the frame's centre
        rms[i] = float(np.sqrt(np.mean(short * short)) + 1e-12)
        # difference function via autocorrelation terms (vectorised over tau)
        e0 = np.sum(seg * seg)
        cs = np.concatenate(([0.0], np.cumsum(frame * frame)))
        e_tau = cs[taus + win] - cs[taus]
        corr = np.correlate(frame, seg, "valid")[1 : tau_max + 1]  # Σ seg[k]·frame[k+τ] for τ = 1 … τmax
        d = e0 + e_tau - 2 * corr
        cmnd = d * taus / np.maximum(np.cumsum(d), 1e-12)
        cand = np.where(cmnd[tau_min - 1 :] < threshold)[0]
        if len(cand):
            t = cand[0] + tau_min - 1
            while t + 1 < len(cmnd) and cmnd[t + 1] < cmnd[t]:
                t += 1
        else:
            t = int(np.argmin(cmnd[tau_min - 1 :]) + tau_min - 1)
        ap[i] = float(cmnd[t])
        # parabolic interpolation of the dip
        if 0 < t < len(cmnd) - 1:
            a1, b1, c1 = cmnd[t - 1], cmnd[t], cmnd[t + 1]
            den = a1 - 2 * b1 + c1
            off = 0.5 * (a1 - c1) / den if den else 0.0
        else:
            off = 0.0
        f0[i] = sr / (t + 1 + off)
    return f0, ap, rms


def transcribe(x: np.ndarray, sr: int) -> list[dict]:
    """notes {pitch, start, end, velocity} of a single melody line"""
    x = _resample(x.astype(np.float32), sr, 16000)
    sr = 16000
    if not len(x):
        return []
    peak = float(np.max(np.abs(x))) or 1.0
    x = x / peak
    f0, ap, rms = yin(x, sr)
    if not len(f0):
        return []
    # frame i is centred win/2 after i·HOP
    centre = (int(sr / FMIN) + int(0.025 * sr)) / 2 / sr
    at = lambda frame: round(frame * HOP + centre, 3)  # noqa: E731
    db = 20 * np.log10(rms + 1e-9)
    # quiet = near the noise floor; never above 20 dB under the loudest frame (a song with no rests
    # has its 'quiet' percentile at playing level)
    floor = max(min(float(np.percentile(db, 10)) + 6, float(db.max()) - 20), float(db.max()) - 50)
    voiced = (ap < 0.3) & (db > floor) & (f0 >= FMIN) & (f0 <= FMAX)
    midi = np.where(voiced, 69 + 12 * np.log2(np.maximum(f0, 1) / 440), 0)
    # onsets: energy rises (log, rectified, peak-picked) — a re-struck note at the same pitch
    # rise over the quietest of the last 40 ms: a re-struck note stands out of the room's tail
    onset = np.zeros(len(db), bool)
    rise = np.array([db[i] - db[max(0, i - 4) : i + 1].min() for i in range(len(db))])
    last = -10
    for i in range(1, len(rise) - 1):
        if rise[i] > ONSET_RISE_DB and rise[i] >= rise[i - 1] and rise[i] >= rise[i + 1] and i - last > 5:
            # the strongest rise is where the attack ends: the onset is where it began
            a0 = max(0, i - 4)
            k = a0 + int(np.argmin(db[a0 : i + 1]))
            onset[min(i, k + 1)] = True
            last = i
    # a repeated note in a reverberant room: the gap is only a dip in the loudness
    for i in range(5, len(db) - 6):
        if db[i] <= db[i - 1] and db[i] <= db[i + 1] and db[i + 1 : i + 6].max() - db[i] > 3.0 and db[i - 5 : i].max() - db[i] > 2.0 and not onset[max(0, i - 4) : i + 5].any():
            onset[i + 1] = True
    notes: list[dict] = []
    i = 0
    n = len(midi)
    while i < n:
        if not voiced[i]:
            i += 1
            continue
        j = i + 1
        gap = 0
        while j < n:
            if voiced[j]:
                # a new note when the pitch moves by more than ~0.6 semitone for a few frames, or a new onset
                if abs(midi[j] - np.median(midi[i:j][voiced[i:j]])) > 0.6 and j + 2 < n and all(abs(midi[k] - midi[j]) < 0.6 for k in (j + 1, j + 2) if voiced[k]):
                    break
                if onset[j] and j - i > 4:
                    break
                gap = 0
            else:
                gap += 1
                if gap > 3:  # 30 ms of silence ends it
                    j -= gap - 1
                    break
            j += 1
        run = midi[i:j][voiced[i:j]]
        if len(run) and (j - i) * HOP >= 0.06:
            p = int(round(float(np.median(run))))
            loud = float(np.max(db[i:j]))
            vel = int(np.clip(40 + (loud - floor) * 1.6, 20, 127))
            if notes and notes[-1]["pitch"] == p and at(i) - notes[-1]["end"] < 0.03 and not onset[i]:
                notes[-1]["end"] = at(j)  # a dropout inside one note
            else:
                # the attack comes before the pitch is clear (a soft attack, or the room still ringing
                # with the last note): start at the latest attack up to 80 ms earlier, else where the
                # loudness began to rise
                prev_end = int(round((notes[-1]["end"] - centre) / HOP)) if notes else 0
                lo = max(prev_end, i - 12)
                hits = [f for f in range(lo, i + 1) if onset[f]]
                if hits:
                    k = hits[-1]
                else:
                    k = i
                    while k > lo and db[k - 1] < db[k] - 0.4:
                        k -= 1
                notes.append({"pitch": p, "start": max(0.0, at(k)), "end": at(j), "velocity": vel})
        i = max(j, i + 1)
    # a few frames at the wrong pitch (often an octave off while the room still rings with the last
    # note) just before a note: they belong to that note's start
    clean: list[dict] = []
    for k, nt in enumerate(notes):
        nxt = notes[k + 1] if k + 1 < len(notes) else None
        if nt["end"] - nt["start"] < 0.1 and nxt and nxt["start"] - nt["end"] < 0.03 and nxt["end"] - nxt["start"] > nt["end"] - nt["start"]:
            nxt["start"] = nt["start"]
            continue
        clean.append(nt)
    return clean


def transcribe_wav(data: bytes) -> dict:
    x, sr = read_wav(data)
    notes = transcribe(x, sr)
    return {
        "notes": notes,
        "kind": "monophonic",
        "gate": {"draft": True, "noteF1Needed": GATE_NOTE_F1, "note": "Draft transcription — check and edit before you use it. Not used for scoring."},
        "seconds": round(len(x) / sr, 3),
    }


def transcribe_piano_wav(data: bytes) -> dict:
    """piano with chords: the trained model when installed (transcribe_model), else the CPU baseline"""
    from . import transcribe_model
    from .transcribe_poly import transcribe_poly

    x, sr = read_wav(data)
    engine = "model" if transcribe_model.available() else "baseline"
    notes = transcribe_model.transcribe_with_model(x, sr) if engine == "model" else transcribe_poly(x, sr)
    return {
        "notes": notes,
        "kind": "polyphonic",
        "engine": engine,
        "gate": {"draft": True, "noteF1Needed": GATE_NOTE_F1, "note": "Draft transcription of piano — check and edit before you use it. Not used for scoring."},
        "seconds": round(len(x) / sr, 3),
    }


def notes_to_midi(notes: list[dict], bpm: float = 120.0) -> bytes:
    """a one-track MIDI file of the draft (120 BPM, so 1 s = 2 beats)"""
    import mido

    tpb = 480
    mid = mido.MidiFile(type=0, ticks_per_beat=tpb)
    tr = mido.MidiTrack([mido.MetaMessage("track_name", name="Draft transcription", time=0), mido.MetaMessage("set_tempo", tempo=int(60e6 / bpm), time=0)])
    ev = []
    per_sec = tpb * bpm / 60
    for n in notes:
        ev.append((round(n["start"] * per_sec), 1, mido.Message("note_on", note=n["pitch"], velocity=n["velocity"])))
        ev.append((round(n["end"] * per_sec), 0, mido.Message("note_off", note=n["pitch"], velocity=0)))
    ev.sort(key=lambda e: (e[0], e[1]))
    last = 0
    for t, _, m in ev:
        tr.append(m.copy(time=t - last))
        last = t
    mid.tracks.append(tr)
    buf = io.BytesIO()
    mid.save(file=buf)
    return buf.getvalue()

