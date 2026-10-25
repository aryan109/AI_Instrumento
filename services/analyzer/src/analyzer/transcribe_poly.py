"""Polyphonic piano transcription (plan C6.5): a recording of piano with chords → notes.

Baseline on the CPU (numpy only):
  1. a log-magnitude spectrogram (16 kHz, 4096-point window zero-padded to 8192, 16 ms hop) and,
     for onsets, the half-wave-rectified spectral flux of a short 1024-point spectrogram
  2. per frame, iterative harmonic estimation (after Klapuri 2006): the pitch whose harmonics carry
     the most energy is taken, its harmonics are removed from the spectrum, and the next one is
     looked for, until what is left is weak (at most 8 notes; C2–C7)
  3. notes: per pitch, runs of frames where it was found, split at onsets, at least 60 ms long

A trained model (Onsets-and-Frames / Basic Pitch style) does better on real pianos: `transcribe_model`
runs one through ONNX on the DGX and decodes its posteriorgrams with `posteriorgram_notes` below.
Everything stays labelled a draft until the evaluation passes the agreed threshold.
"""

from __future__ import annotations

import numpy as np

SR = 16000
HOP = 256  # 16 ms
N_WIN = 4096
N_FFT = 8192
PMIN, PMAX = 36, 96  # C2 … C7
HARMONICS = 8
STOP_RATIO = 0.3  # a further note must have this share of the first one's salience


def _stft(x: np.ndarray, n_win: int, n_fft: int, hop: int) -> np.ndarray:
    win = np.hanning(n_win).astype(np.float32)
    pad = np.concatenate([np.zeros(n_win // 2, np.float32), x, np.zeros(n_win // 2, np.float32)])
    n = 1 + (len(pad) - n_win) // hop
    frames = np.lib.stride_tricks.as_strided(pad, shape=(n, n_win), strides=(pad.strides[0] * hop, pad.strides[0]))
    return np.abs(np.fft.rfft(frames * win, n=n_fft, axis=1)).astype(np.float32)


def _pitch_bins(n_fft: int) -> list[list[np.ndarray]]:
    """for each candidate pitch, the bins of each harmonic (±0.35 semitone, inharmonicity allowed)"""
    out = []
    for p in range(PMIN, PMAX + 1):
        f0 = 440 * 2 ** ((p - 69) / 12)
        hs = []
        for h in range(1, HARMONICS + 1):
            # piano strings are slightly inharmonic: upper partials sit a little sharp
            f = h * f0 * np.sqrt(1 + 0.0004 * h * h)
            if f > SR / 2 - 200:
                break
            lo = int(np.floor(f * 2 ** (-0.35 / 12) * n_fft / SR))
            hi = int(np.ceil(f * 2 ** (0.35 / 12) * n_fft / SR))
            hs.append(np.arange(lo, hi + 1))
        out.append(hs)
    return out


def multipitch(mag: np.ndarray, max_notes: int = 8, stop_ratio: float = STOP_RATIO) -> np.ndarray:
    """frames × pitches salience of the pitches found (0 = not found)"""
    bins = _pitch_bins(N_FFT)
    n = mag.shape[0]
    act = np.zeros((n, PMAX - PMIN + 1), np.float32)
    weights = [1.0 / (h + 0.6) for h in range(1, HARMONICS + 1)]
    spec_all = np.log1p(mag * 20)
    # each frequency's noise floor (its quiet level over the recording) is not music: take it off
    floor = np.percentile(spec_all, 20, axis=0)
    spec_all = np.maximum(0, spec_all - floor - 0.15)
    for t in range(n):
        spec = spec_all[t].copy()
        # whiten: subtract a smooth spectral envelope so loud low notes do not swamp the rest
        k = 64
        env = np.convolve(spec, np.ones(k) / k, mode="same")
        spec = np.maximum(0, spec - env)
        first = None
        for _ in range(max_notes):
            sal = np.array([sum(weights[h] * float(spec[b].max()) for h, b in enumerate(hs)) for hs in bins])
            # a candidate an octave below a real note shares every other harmonic: favour the one whose
            # fundamental itself is present
            fund = np.array([float(spec[hs[0]].max()) for hs in bins])
            sal = sal * (0.5 + 0.5 * np.minimum(1, fund / (np.max(fund) + 1e-9) * 3))
            i = int(np.argmax(sal))
            if first is None:
                first = sal[i]
                if first < 0.3:
                    break
            elif sal[i] < first * stop_ratio:
                break
            act[t, i] = sal[i]
            # take its harmonics out (a partial shared with another note keeps some), and its
            # neighbours a semitone away, which share its spectral spread
            for h, b in enumerate(bins[i]):
                spec[b] *= 0.0 if h == 0 else 0.35
            for nb in (i - 1, i + 1):
                if 0 <= nb < len(bins):
                    spec[bins[nb][0]] *= 0.2
    return act


def onsets(x: np.ndarray) -> np.ndarray:
    """frame-wise onset strength (spectral flux of a short spectrogram, aligned to HOP frames)"""
    mag = _stft(x, 1024, 1024, HOP)
    lg = np.log1p(mag * 50)
    # noise does not make onsets: each bin's floor is taken off before the flux
    lg = np.maximum(0, lg - np.percentile(lg, 30, axis=0) - 0.3)
    flux = np.maximum(0, np.diff(lg, axis=0, prepend=lg[:1])).sum(axis=1)
    # adaptive: how far above the local median (±0.25 s) the flux rises
    w = 15
    pad = np.pad(flux, w, mode="edge")
    med = np.array([np.median(pad[i : i + 2 * w + 1]) for i in range(len(flux))])
    flux = np.maximum(0, flux - med)
    return flux / (np.percentile(flux, 99) + 1e-9)


def transcribe_poly(x: np.ndarray, sr: int) -> list[dict]:
    from .transcribe import _resample

    x = _resample(x.astype(np.float32), sr, SR)
    if not len(x):
        return []
    x = x / (np.max(np.abs(x)) or 1)
    mag = _stft(x, N_WIN, N_FFT, HOP)
    act = multipitch(mag)
    # a frame whose strongest pitch is weak next to the loud parts of the recording is silence
    # (noise, the room's tail): nothing is played there
    strongest = act.max(axis=1)
    loud = float(np.percentile(strongest[strongest > 0], 95)) if (strongest > 0).any() else 0.0
    act[strongest < 0.25 * loud] = 0
    # and within a frame, a pitch far weaker than that frame's strongest is a leftover partial
    act[act < 0.18 * strongest[:, None]] = 0
    flux = onsets(x)[: len(act)]
    peaks = np.zeros(len(flux), bool)
    for i in range(1, len(flux) - 1):
        if flux[i] > 0.3 and flux[i] >= flux[i - 1] and flux[i] >= flux[i + 1]:
            peaks[i] = True
    fps = SR / HOP
    notes = []
    for j in range(act.shape[1]):
        a = act[:, j]
        on = a > 0
        # bridge holes of up to 3 frames (48 ms): the room's ringing makes a held note flicker
        for gap in (1, 2, 3):
            for t in range(1, len(on) - gap):
                if on[t - 1] and not on[t] and on[min(len(on) - 1, t + gap)]:
                    on[t : t + gap] = True
        t = 0
        while t < len(on):
            if not on[t]:
                t += 1
                continue
            s = t
            t += 1
            # a re-strike of the same key: an onset where *this* pitch gets clearly louder
            while t < len(on) and on[t] and not (t > s + 4 and peaks[t] and a[t] > 2.0 * float(a[max(s, t - 4) : t].min() + 1e-6)):
                t += 1
            if (t - s) / fps >= 0.08:
                # the note starts at the onset just before it was first heard (the long window lags)
                k = s
                while k > max(0, s - 8) and not peaks[k]:
                    k -= 1
                start = (k if peaks[k] else s) / fps
                vel = int(np.clip(40 + 25 * float(np.max(a[s:t])), 20, 127))
                notes.append({"pitch": PMIN + j, "start": round(start, 3), "end": round(t / fps, 3), "velocity": vel})
    notes.sort(key=lambda n: (n["start"], n["pitch"]))
    return notes


# ------------------------------------------------------------------ trained models (posteriorgrams)


def posteriorgram_notes(onset: np.ndarray, frame: np.ndarray, fps: float, midi_offset: int = 21, onset_threshold: float = 0.5, frame_threshold: float = 0.3, min_frames: int = 5) -> list[dict]:
    """notes from a model's per-frame onset and frame probabilities (frames × pitches), the way
    Onsets-and-Frames decodes: a note starts at an onset peak above `onset_threshold` and lasts while
    its frame probability stays above `frame_threshold`."""
    n, k = frame.shape
    notes = []
    for j in range(k):
        o = onset[:, j]
        f = frame[:, j]
        t = 0
        while t < n:
            peak = o[t] >= onset_threshold and (t == 0 or o[t] >= o[t - 1]) and (t + 1 >= n or o[t] >= o[t + 1])
            if not peak:
                t += 1
                continue
            s = t
            t += 1
            while t < n and f[t] >= frame_threshold and not (o[t] >= onset_threshold and o[t] > o[t - 1] and t - s > 2):
                t += 1
            if t - s >= min_frames:
                notes.append({"pitch": midi_offset + j, "start": round(s / fps, 3), "end": round(t / fps, 3), "velocity": int(np.clip(30 + 97 * float(f[s:t].mean()), 1, 127))})
    notes.sort(key=lambda x: (x["start"], x["pitch"]))
    return notes
