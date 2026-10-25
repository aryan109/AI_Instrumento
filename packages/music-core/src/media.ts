/**
 * Audio / video import (plan C6.4): what the app does with a recording — a waveform to look at,
 * manual segments, a beat grid from tap-tempo, and an alignment that maps the recording's time to
 * a MIDI song's time (or to its own beat grid). There is deliberately **no note-level scoring from
 * audio** here: transcription is a research question (C6.5) and stays out of the learning loop.
 */

export interface Waveform {
  /** seconds */
  duration: number;
  sampleRate: number;
  /** per bucket: [min, max] in −1…1 */
  peaks: [number, number][];
}

/** min/max per bucket over all channels (channels: one Float32Array per channel) */
export function waveformPeaks(channels: Float32Array[], sampleRate: number, buckets: number): Waveform {
  const length = channels[0]?.length ?? 0;
  const n = Math.max(1, Math.min(buckets, length || 1));
  const peaks: [number, number][] = [];
  for (let b = 0; b < n; b++) {
    const s0 = Math.floor((b * length) / n);
    const s1 = Math.max(s0 + 1, Math.floor(((b + 1) * length) / n));
    let lo = 0;
    let hi = 0;
    for (const ch of channels)
      for (let i = s0; i < s1 && i < ch.length; i++) {
        const v = ch[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    peaks.push([lo, hi]);
  }
  return { duration: length / sampleRate, sampleRate, peaks };
}

// ------------------------------------------------------------------ tap tempo and the beat grid

export interface TapTempo {
  bpm: number;
  /** time of a beat (seconds): the grid runs through it */
  phase: number;
  /** 0–1: how even the taps were */
  confidence: number;
  taps: number;
}

/**
 * BPM from taps (seconds). Uses the median interval (robust to one late tap), then a least-squares
 * line through the taps for an exact tempo and phase. Needs at least 4 taps.
 */
export function tapTempo(taps: number[]): TapTempo | null {
  const t = [...taps].sort((a, b) => a - b);
  if (t.length < 4) return null;
  const iv = t.slice(1).map((x, i) => x - t[i]);
  const sorted = [...iv].sort((a, b) => a - b);
  const med = sorted[sorted.length >> 1];
  if (!(med > 0.2 && med < 2)) return null; // 30–300 BPM
  // beat number of each tap relative to the first (a missed tap skips a number)
  const k = t.map((x) => Math.round((x - t[0]) / med));
  const n = t.length;
  const mk = k.reduce((a, b) => a + b, 0) / n;
  const mt = t.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (k[i] - mk) * (t[i] - mt);
    den += (k[i] - mk) ** 2;
  }
  const spb = den ? num / den : med;
  const phase = mt - spb * mk;
  const resid = Math.sqrt(t.reduce((a, x, i) => a + (x - (phase + spb * k[i])) ** 2, 0) / n);
  return { bpm: 60 / spb, phase, confidence: Math.max(0, Math.min(1, 1 - resid / (spb * 0.15))), taps: n };
}

export interface BeatGrid {
  bpm: number;
  /** seconds of beat 1 of bar 1 */
  firstDownbeat: number;
  meter: [number, number];
}

/** beats of a grid over [0, duration], numbered like a timeline's beat grid */
export function gridBeats(g: BeatGrid, duration: number): { t: number; bar: number; beat: number }[] {
  const spb = 60 / g.bpm;
  const out: { t: number; bar: number; beat: number }[] = [];
  const num = g.meter[0] || 4;
  const first = Math.ceil(-g.firstDownbeat / spb - 1e-9);
  for (let i = first; g.firstDownbeat + i * spb <= duration + 1e-9; i++) {
    const t = g.firstDownbeat + i * spb;
    if (t < -1e-9) continue;
    const bar = Math.floor(i / num) + 1;
    out.push({ t: Math.max(0, t), bar, beat: (((i % num) + num) % num) + 1 });
  }
  return out;
}

/** a grid from tap tempo: the tap nearest `downbeatAt` (seconds) becomes bar 1, beat 1 */
export function gridFromTaps(tt: TapTempo, downbeatAt: number, meter: [number, number]): BeatGrid {
  const spb = 60 / tt.bpm;
  const k = Math.round((downbeatAt - tt.phase) / spb);
  return { bpm: tt.bpm, firstDownbeat: tt.phase + k * spb, meter };
}

// ------------------------------------------------------------------ manual segments

export interface MediaSegment {
  /** seconds */
  start: number;
  label: string;
}

/** add a boundary (kept sorted; one within 50 ms of another is the same boundary) */
export function addSegment(segs: MediaSegment[], start: number, label?: string): MediaSegment[] {
  if (segs.some((s) => Math.abs(s.start - start) < 0.05)) return segs;
  const used = new Set(segs.map((s) => s.label));
  let auto = 'A';
  while (used.has(auto)) auto = String.fromCharCode(auto.charCodeAt(0) + 1);
  return [...segs, { start: Math.max(0, start), label: label ?? auto }].sort((a, b) => a.start - b.start);
}

export const removeSegment = (segs: MediaSegment[], start: number) => segs.filter((s) => Math.abs(s.start - start) >= 0.05);

/** snap a time to the nearest beat (or downbeat) of a grid */
export function snapToGrid(t: number, g: BeatGrid, downbeatsOnly = false): number {
  const spb = (60 / g.bpm) * (downbeatsOnly ? g.meter[0] || 4 : 1);
  return g.firstDownbeat + Math.round((t - g.firstDownbeat) / spb) * spb;
}

/** the segments as [start, end) ranges over the recording */
export function segmentRanges(segs: MediaSegment[], duration: number): { label: string; start: number; end: number }[] {
  const s = [...segs].sort((a, b) => a.start - b.start);
  return s.map((x, i) => ({ label: x.label, start: x.start, end: s[i + 1]?.start ?? duration }));
}

// ------------------------------------------------------------------ alignment to a song

/**
 * Recording ↔ song time: songTime = (mediaTime − offset) × rate. `offset` is where song time 0
 * falls in the recording; `rate` > 1 when the recording is slower than the MIDI file.
 */
export interface MediaAlignment {
  songId: string;
  offset: number;
  rate: number;
}

export const toSongTime = (a: Pick<MediaAlignment, 'offset' | 'rate'>, mediaTime: number) => (mediaTime - a.offset) * a.rate;
export const toMediaTime = (a: Pick<MediaAlignment, 'offset' | 'rate'>, songTime: number) => songTime / a.rate + a.offset;

/** one anchor: this moment in the recording is this moment in the song (rate unchanged) */
export function anchorAt(a: MediaAlignment, mediaTime: number, songTime: number): MediaAlignment {
  return { ...a, offset: mediaTime - songTime / a.rate };
}

/** two anchors fix both offset and rate (e.g. the first and the last note) */
export function twoAnchors(songId: string, m1: number, s1: number, m2: number, s2: number): MediaAlignment | null {
  if (Math.abs(m2 - m1) < 0.5 || Math.abs(s2 - s1) < 0.5) return null;
  const rate = (s2 - s1) / (m2 - m1);
  if (!(rate > 0.25 && rate < 4)) return null;
  return { songId, rate, offset: m1 - s1 / rate };
}

/** formats the app accepts (Chrome decodes all of these; the browser is the decoder) */
export const MEDIA_TYPES: Record<string, { kind: 'audio' | 'video'; label: string }> = {
  'audio/mpeg': { kind: 'audio', label: 'MP3' },
  'audio/wav': { kind: 'audio', label: 'WAV' },
  'audio/x-wav': { kind: 'audio', label: 'WAV' },
  'audio/wave': { kind: 'audio', label: 'WAV' },
  'audio/mp4': { kind: 'audio', label: 'M4A' },
  'audio/x-m4a': { kind: 'audio', label: 'M4A' },
  'audio/aac': { kind: 'audio', label: 'AAC' },
  'video/mp4': { kind: 'video', label: 'MP4' },
};
const EXT: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'video/mp4' };
export const MEDIA_MAX_BYTES = 300 * 1024 * 1024;

/** the media type of a file, from its type or its extension; null when not supported */
export function mediaTypeOf(fileName: string, mime?: string): string | null {
  if (mime && MEDIA_TYPES[mime]) return mime;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return EXT[ext] ?? null;
}
