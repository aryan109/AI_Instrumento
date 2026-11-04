/**
 * Real piano notes for the microphone tests: the Salamander Grand samples in the repo (one every
 * minor third), decoded with FFmpeg to 48 kHz mono, and moved by a semitone or two by resampling
 * to reach the notes in between. FFmpeg is needed (it is for the exporter too); without it the
 * tests are skipped.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

export const SR = 48000;
const DIR = join(__dirname, '..', '..', 'apps', 'web', 'public', 'audio', 'salamander');
const NAMES: Record<string, number> = { C: 0, Ds: 3, Fs: 6, A: 9 };
export const SAMPLE_PITCHES: number[] = [];
for (let oct = 0; oct <= 8; oct++)
  for (const [n, pc] of Object.entries(NAMES)) {
    const p = 12 * (oct + 1) + pc;
    if (p >= 21 && p <= 108) SAMPLE_PITCHES.push(p);
  }
const fileOf = (p: number) => {
  const name = Object.entries(NAMES).find(([, pc]) => pc === p % 12)![0];
  return join(DIR, `${name}${Math.floor(p / 12) - 1}.mp3`);
};

export const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const decoded = new Map<number, Float32Array>();
function decode(p: number): Float32Array {
  let d = decoded.get(p);
  if (!d) {
    const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', fileOf(p), '-t', '2', '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 64 << 20 });
    d = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4).slice();
    // start at the attack
    let i = 0;
    while (i < d.length && Math.abs(d[i]) < 0.01) i++;
    d = d.slice(Math.max(0, i - 48));
    decoded.set(p, d);
  }
  return d;
}

/** a piano note at `pitch`, `sec` long, peak-normalised then scaled by `gain`, detuned by `cents` */
export function pianoNote(pitch: number, sec = 0.6, gain = 0.5, cents = 0): Float32Array {
  const base = SAMPLE_PITCHES.reduce((a, b) => (Math.abs(b - pitch) < Math.abs(a - pitch) ? b : a));
  const src = decode(base);
  const ratio = 2 ** ((pitch - base) / 12 + cents / 1200);
  const n = Math.round(sec * SR);
  const out = new Float32Array(n);
  let peak = 1e-9;
  for (let i = 0; i < n; i++) {
    const x = i * ratio;
    const k = Math.floor(x);
    if (k + 1 >= src.length) break;
    out[i] = src[k] + (src[k + 1] - src[k]) * (x - k);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] *= gain / peak;
  return out;
}

/** a repeatable noise (room hum plus hiss) at `rms` */
export function roomNoise(n: number, rms: number, seed = 1): Float32Array {
  const out = new Float32Array(n);
  let s = seed >>> 0 || 1;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const white = (s >>> 0) / 4294967296 - 0.5;
    out[i] = white + 0.3 * Math.sin((2 * Math.PI * 50 * i) / SR) + 0.15 * Math.sin((2 * Math.PI * 150 * i) / SR);
    sum += out[i] * out[i];
  }
  const k = rms / Math.sqrt(sum / n);
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/** mix `parts` placed at seconds into one buffer of `sec`, plus noise */
export function scene(sec: number, parts: { at: number; x: Float32Array }[], noiseRms = 0): Float32Array {
  const out = noiseRms ? roomNoise(Math.round(sec * SR), noiseRms) : new Float32Array(Math.round(sec * SR));
  for (const { at, x } of parts) {
    const o = Math.round(at * SR);
    for (let i = 0; i < x.length && o + i < out.length; i++) out[o + i] += x[i];
  }
  return out;
}
