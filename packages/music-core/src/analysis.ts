/**
 * On-device lightweight analysis (plan P5.1). Runs in the browser, offline, in milliseconds:
 *   - key candidates (Krumhansl–Schmuckler profile correlation) with a confidence margin
 *   - pitch-class histogram (duration × velocity weighted)
 *   - meter from the file, flagged when the file has no time signature
 *   - note-density and energy (velocity × density) curves
 * Every result carries a confidence; nothing is presented as certain.
 */

export interface AnalysisNote {
  pitch: number;
  start: number;
  end: number;
  velocity: number;
}

// Krumhansl & Kessler (1982) key profiles, tonic first
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** spelled the way musicians write the key */
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

export interface KeyCandidate {
  tonicPc: number;
  mode: 'major' | 'minor';
  /** e.g. "Db major", "F# minor" */
  name: string;
  /** Pearson correlation with the profile, −1…1 */
  r: number;
}

export interface KeyEstimate {
  best: KeyCandidate;
  /** top 4, best first */
  candidates: KeyCandidate[];
  /**
   * 0–1: how clearly the best key beats the runner-up (scaled margin between correlations).
   * Relative major/minor pairs share notes, so they are often close: shown, never hidden.
   */
  confidence: number;
}

export function pitchClassHistogram(notes: AnalysisNote[]): number[] {
  const h = new Array(12).fill(0);
  for (const n of notes) h[((n.pitch % 12) + 12) % 12] += Math.max(0.05, n.end - n.start) * (0.4 + 0.6 * (n.velocity / 127));
  const sum = h.reduce((a, b) => a + b, 0) || 1;
  return h.map((x) => x / sum);
}

function pearson(a: number[], b: number[]): number {
  const ma = a.reduce((x, y) => x + y, 0) / a.length;
  const mb = b.reduce((x, y) => x + y, 0) / b.length;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

export function estimateKey(notes: AnalysisNote[]): KeyEstimate {
  const hist = pitchClassHistogram(notes);
  const all: KeyCandidate[] = [];
  for (let t = 0; t < 12; t++) {
    const rot = (p: number[]) => p.map((_, i) => p[(i - t + 12) % 12]);
    all.push({ tonicPc: t, mode: 'major', name: `${MAJOR_NAMES[t]} major`, r: pearson(hist, rot(MAJOR)) });
    all.push({ tonicPc: t, mode: 'minor', name: `${MINOR_NAMES[t]} minor`, r: pearson(hist, rot(MINOR)) });
  }
  all.sort((a, b) => b.r - a.r);
  const margin = all[0].r - all[1].r;
  // a margin of 0.15 or more is a clear call; a tiny or negative correlation is never confident
  const confidence = Math.max(0, Math.min(1, margin / 0.15)) * Math.max(0, Math.min(1, all[0].r / 0.6));
  return { best: all[0], candidates: all.slice(0, 4), confidence: Math.round(confidence * 100) / 100 };
}

export interface MeterInfo {
  numerator: number;
  denominator: number;
  /** false when the file had no time-signature event (4/4 is then assumed) */
  fromFile: boolean;
  confidence: number;
}

export function meterInfo(timeSignatures: { numerator: number; denominator: number }[], hadEvent: boolean): MeterInfo {
  const ts = timeSignatures[0] ?? { numerator: 4, denominator: 4 };
  return { numerator: ts.numerator, denominator: ts.denominator, fromFile: hadEvent, confidence: hadEvent ? 0.95 : 0.4 };
}

export interface Curves {
  t0: number;
  dt: number;
  /** onsets per second (smoothed) */
  density: number[];
  /** 0–1: velocity × density, normalised to the song's peak */
  energy: number[];
}

/** density and energy every `dt` seconds over a Gaussian window (sigma 1 s) */
export function densityEnergy(notes: AnalysisNote[], dt = 0.5, sigma = 1): Curves {
  if (!notes.length) return { t0: 0, dt, density: [], energy: [] };
  const t0 = Math.min(...notes.map((n) => n.start));
  const t1 = Math.max(...notes.map((n) => n.end));
  const steps = Math.max(1, Math.ceil((t1 - t0) / dt) + 1);
  const density: number[] = [];
  const raw: number[] = [];
  const norm = 1 / (sigma * Math.sqrt(2 * Math.PI));
  for (let i = 0; i < steps; i++) {
    const t = t0 + i * dt;
    let d = 0;
    let e = 0;
    for (const n of notes) {
      const w = norm * Math.exp(-((n.start - t) ** 2) / (2 * sigma * sigma));
      d += w;
      e += w * (n.velocity / 127);
    }
    density.push(Math.round(d * 1000) / 1000);
    raw.push(e);
  }
  const peak = Math.max(...raw) || 1;
  return { t0, dt, density, energy: raw.map((x) => Math.round((x / peak) * 1000) / 1000) };
}

export interface OnDeviceAnalysis {
  version: string;
  key: KeyEstimate;
  pitchClasses: number[];
  meter: MeterInfo;
  curves: Curves;
}

export const ON_DEVICE_ANALYSIS_VERSION = 'device-1';

export function analyseNotes(notes: AnalysisNote[], timeSignatures: { numerator: number; denominator: number }[] = [], hadTimeSignature = timeSignatures.length > 0): OnDeviceAnalysis {
  return {
    version: ON_DEVICE_ANALYSIS_VERSION,
    key: estimateKey(notes),
    pitchClasses: pitchClassHistogram(notes),
    meter: meterInfo(timeSignatures, hadTimeSignature),
    curves: densityEnergy(notes),
  };
}

export const PITCH_CLASS_NAMES = NAMES;
