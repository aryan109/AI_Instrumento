/**
 * Practise with the microphone (feedback plan item 3): "is the note I am waiting for sounding now?"
 *
 * Practise always knows the note (or chord) it waits for, so instead of transcribing everything the
 * detector checks the expected pitches only, which is fast and copes with a real piano's strong
 * overtones (they fool plain pitch trackers by an octave):
 *
 *  1. onsets: the energy of the high-passed signal (the hammer's attack) jumps above the recent
 *     level and the noise floor, so a repeated note counts again;
 *  2. for each onset, about 40–60 ms later: a harmonic sum at each expected pitch (Goertzel filters
 *     at the first harmonics, tuned to the piano) must clearly beat the neighbouring semitones, must
 *     have grown since just before the onset (an old ringing note does not count), and must not be
 *     the octave above or below;
 *  3. when no expected note passes, a harmonic sum with a sub-harmonic penalty over the keyboard
 *     names the note that was played ("you played E"), when it is clear enough.
 *
 * Pure and synchronous: feed it blocks of samples (from an AudioWorklet in the browser, from
 * decoded recordings in tests) and it returns what it heard.
 */

export interface MicDetectorOptions {
  sampleRate: number;
  /** the piano's tuning against A4 = 440 Hz, in cents (old pianos are often 10–40 cents flat) */
  tuningCents?: number;
  /** mean square of the room's noise (from the setup); measured on the fly when absent */
  noiseFloor?: number;
  /** for tuning the thresholds: every check made at an onset */
  onCheck?: (check: { t: number; pitch: number; sharpness: number; margin: number; grew: boolean; grewBy: number; notOctaveUp: boolean; notOctaveDown: boolean; strength: number }) => void;
}

export interface MicHeard {
  pitch: number;
  /** the onset, in seconds from the first sample fed */
  t: number;
  /** when it was decided, in seconds from the first sample fed (t + the analysis delay) */
  decidedAt: number;
  /** true: one of the expected pitches; false: another note, named by the pitch estimate */
  expected: boolean;
}

const HOP = 256;
const HARMONICS = 8;
/** skip the hammer's first noise before analysing */
const SKIP_SEC = 0.006;
/** an onset can follow another after this long */
const REFRACTORY_SEC = 0.07;

export const midiToHz = (pitch: number, cents = 0) => 440 * 2 ** ((pitch - 69) / 12 + cents / 1200);

/** analysis window for a pitch: longer for low notes, whose harmonics are close together */
export function windowFor(pitch: number, sampleRate: number): number {
  const sec = pitch >= 60 ? 0.043 : pitch >= 48 ? 0.064 : 0.085;
  return Math.round(sec * sampleRate);
}

/** amplitude of `x` at frequency `hz` (Hann-windowed Goertzel), normalised by the window */
function goertzel(x: Float32Array, hz: number, sampleRate: number, win: Float32Array): number {
  const w = (2 * Math.PI * hz) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let n = 0; n < x.length; n++) {
    const s = x[n] * win[n] + coeff * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return Math.sqrt(Math.max(0, power)) / (x.length / 2);
}

const hannCache = new Map<number, Float32Array>();
function hann(n: number): Float32Array {
  let w = hannCache.get(n);
  if (!w) {
    w = new Float32Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    hannCache.set(n, w);
  }
  return w;
}

/** spectrum probe on one window: amplitudes at any frequency, cached */
class Probe {
  private cache = new Map<number, number>();
  private win: Float32Array;
  constructor(
    private x: Float32Array,
    private sampleRate: number,
  ) {
    this.win = hann(x.length);
  }
  at(hz: number): number {
    if (hz <= 20 || hz >= this.sampleRate * 0.45) return 0;
    const key = Math.round(hz * 4);
    let v = this.cache.get(key);
    if (v === undefined) {
      v = goertzel(this.x, hz, this.sampleRate, this.win);
      this.cache.set(key, v);
    }
    return v;
  }
  /** sum of the first harmonics of `f` (piano strings are slightly stretched: a little inharmonicity) */
  harmonics(f: number, from = 1, step = 1): number {
    let s = 0;
    for (let h = from; h <= HARMONICS; h += step) s += this.at(f * h * Math.sqrt(1 + 0.0004 * h * h));
    return s;
  }
  /** the same, weighted towards the higher harmonics: they are further apart from a neighbouring
   *  semitone's, so they tell the two apart better in a short window */
  sharp(f: number): number {
    let s = 0;
    for (let h = 1; h <= HARMONICS; h++) s += Math.sqrt(h) * this.at(f * h * Math.sqrt(1 + 0.0004 * h * h));
    return s;
  }
}

export class ExpectedNoteDetector {
  readonly sampleRate: number;
  tuningCents: number;
  private expected: number[] = [];
  /** ring buffer of the last two seconds */
  private ring: Float32Array;
  private written = 0;
  private hopBuf = new Float32Array(HOP);
  private hopFill = 0;
  private prevSample = 0;
  private hfHistory: number[] = [];
  private eHistory: number[] = [];
  private lastHit = new Map<number, { t: number; strength: number }>();
  private noise: number;
  private noiseKnown: boolean;
  private lastOnset = -Infinity;
  private pending: { at: number; sharpness: number }[] = [];
  /** the signal level (mean square) of the last hop, for a level meter */
  level = 0;
  private onCheck: MicDetectorOptions['onCheck'];

  constructor(opts: MicDetectorOptions) {
    this.onCheck = opts.onCheck;
    this.sampleRate = opts.sampleRate;
    this.tuningCents = opts.tuningCents ?? 0;
    this.noise = opts.noiseFloor ?? 1e-7;
    this.noiseKnown = opts.noiseFloor !== undefined;
    this.ring = new Float32Array(Math.round(opts.sampleRate * 2));
  }

  /** the pitches Practise is waiting for now (a chord is several) */
  setExpected(pitches: number[]) {
    this.expected = [...pitches];
  }

  get noiseFloor() {
    return this.noise;
  }

  /** feed samples; returns the notes decided during this block */
  push(block: Float32Array): MicHeard[] {
    const out: MicHeard[] = [];
    for (let i = 0; i < block.length; i++) {
      const v = block[i];
      this.ring[this.written % this.ring.length] = v;
      this.written++;
      this.hopBuf[this.hopFill++] = v;
      if (this.hopFill === HOP) {
        this.hop();
        this.hopFill = 0;
      }
    }
    while (this.pending.length) {
      const p = this.pending[0];
      const need = p.at + Math.round(SKIP_SEC * this.sampleRate) + this.longestWindow();
      if (this.written < need) break;
      this.pending.shift();
      out.push(...this.decide(p.at, p.sharpness));
    }
    return out;
  }

  private longestWindow() {
    const lo = this.expected.length ? Math.min(...this.expected) : 60;
    return windowFor(lo, this.sampleRate);
  }

  /** onset detection on one hop */
  private hop() {
    let e = 0;
    let hf = 0;
    let prev = this.prevSample;
    for (let i = 0; i < HOP; i++) {
      const v = this.hopBuf[i];
      e += v * v;
      const d = v - prev;
      hf += d * d;
      prev = v;
    }
    this.prevSample = prev;
    e /= HOP;
    hf /= HOP;
    this.level = e;
    // the recent level: the louder of the hops 2–5 back (an onset can straddle two hops)
    const recentOf = (hist: number[]) => (hist.length >= 3 ? Math.max(...hist.slice(-5, -1)) : Infinity);
    const recentHf = recentOf(this.hfHistory);
    const recentE = recentOf(this.eHistory);
    this.hfHistory.push(hf);
    this.eHistory.push(e);
    if (this.hfHistory.length > 8) this.hfHistory.shift();
    if (this.eHistory.length > 8) this.eHistory.shift();
    const now = this.written - HOP;
    const loudEnough = e > this.noise * 12 && e > 1e-7;
    // the hammer's attack (high frequencies jump), or, under hiss that hides it, the level jumps
    const rise = hf > recentHf * 1.6 || e > recentE * 2;
    if (loudEnough && rise && now - this.lastOnset > REFRACTORY_SEC * this.sampleRate) {
      // the onset itself: the first sample of this hop that rises clearly
      this.lastOnset = now;
      this.pending.push({ at: now, sharpness: hf / Math.max(recentHf, 1e-20) });
    } else if (!this.noiseKnown || e < this.noise * 4) {
      // follow the room's noise while nothing is played (slowly, and fast downwards)
      this.noise = e < this.noise ? this.noise * 0.9 + e * 0.1 : this.noise * 0.998 + e * 0.002;
      if (!this.noiseKnown && this.written > this.sampleRate * 0.25) this.noiseKnown = true;
    }
  }

  /** a window of `n` samples starting at absolute sample `start` */
  private slice(start: number, n: number): Float32Array {
    const out = new Float32Array(n);
    const len = this.ring.length;
    for (let i = 0; i < n; i++) {
      const k = start + i;
      out[i] = k < 0 || k >= this.written || this.written - k > len ? 0 : this.ring[k % len];
    }
    return out;
  }

  private hz(pitch: number) {
    return midiToHz(pitch, this.tuningCents);
  }

  private decide(onset: number, sharpness: number): MicHeard[] {
    const sr = this.sampleRate;
    const skip = Math.round(SKIP_SEC * sr);
    const t = onset / sr;
    const probes = new Map<number, { post: Probe; pre: Probe }>();
    const probe = (n: number) => {
      let p = probes.get(n);
      if (!p) {
        p = { post: new Probe(this.slice(onset + skip, n), sr), pre: new Probe(this.slice(onset - n, n), sr) };
        probes.set(n, p);
      }
      return p;
    };
    const decidedAt = (onset + skip + this.longestWindow()) / sr;

    // 1. the expected pitches (each one of a chord on its own)
    const found: MicHeard[] = [];
    const strengths = new Map<number, number>();
    for (const p of this.expected) {
      const c = this.check(p, this.expected, probe(windowFor(p, sr)));
      strengths.set(p, c.strength);
      this.onCheck?.({ t, pitch: p, sharpness, ...c });
      // the same key again soon: a real strike is about as loud as the last one, or its attack is
      // sudden (sharpness 2 or more); the swell of the strings beating is far quieter than the
      // strike and slow (about 1.6), even when it doubles the level. Within 150 ms it is the same
      // strike. (A much softer restrike under a loud ringing note can be missed.)
      const last = this.lastHit.get(p);
      const since = last ? t - last.t : Infinity;
      const again = since < 0.15 || (since < 1.5 && sharpness < 1.95 && c.strength < last!.strength * 0.35);
      if (c.margin > 1.25 && c.grew && c.notOctaveUp && c.notOctaveDown && !again) found.push({ pitch: p, t, decidedAt, expected: true });
    }
    for (const h of found) this.lastHit.set(h.pitch, { t, strength: strengths.get(h.pitch)! });
    if (found.length) return found;

    // 2. something else was played: name it, when one nearby key clearly passes the same test
    //    (stricter: a false onset on a ringing note must not count as a wrong press)
    const near = this.expected.length ? this.expected[0] : 60;
    let top: { pitch: number; strength: number } | null = null;
    for (let c = Math.max(28, near - 12); c <= Math.min(100, near + 12); c++) {
      if (this.expected.includes(c)) continue;
      const k = this.check(c, [c], probe(windowFor(c, sr)));
      if (k.margin > 1.6 && k.grewBy > 1.8 && k.notOctaveUp && k.notOctaveDown && (!top || k.strength > top.strength)) top = { pitch: c, strength: k.strength };
    }
    return top ? [{ pitch: top.pitch, t, decidedAt, expected: false }] : [];
  }

  /** is pitch `p` the note that just started? (`chord`: the notes expected with it) */
  private check(p: number, chord: number[], { post, pre }: { post: Probe; pre: Probe }) {
    const sr = this.sampleRate;
    const f = this.hz(p);
    const s = post.harmonics(f);
    const neighbours = Math.max(post.sharp(this.hz(p - 1)), post.sharp(this.hz(p + 1)));
    const grewBy = s / Math.max(pre.harmonics(f), 1e-12);
    // the octave above was played: the odd harmonics of p are missing
    const notOctaveUp = chord.includes(p + 12) || post.harmonics(f, 1, 2) > post.harmonics(f, 2, 2) * 0.35;
    // a lower note whose overtones include p's was played (the octave, fifth or twelfth below):
    // its own harmonics, the ones p does not have, are strong
    const perHarmonic = s / HARMONICS;
    const lobe = (1.5 * sr) / windowFor(p, sr);
    let notOctaveDown = true;
    for (const q of [p - 12, p - 7, p - 19, p - 24]) {
      if (chord.includes(q)) continue;
      const fq = this.hz(q);
      let sum = 0;
      let n = 0;
      for (let h = 1; h <= 12 && h * fq < f * HARMONICS; h++) {
        // skip what p, or another note of the chord, explains
        // (within the window's frequency resolution: a strong neighbour leaks into it)
        const explained = [p, ...chord].some((e) => {
          const fe = this.hz(e);
          const k = Math.max(1, Math.round((h * fq) / fe));
          return Math.abs(h * fq - k * fe) < Math.max(0.06 * k * fe, lobe);
        });
        if (explained) continue;
        sum += post.at(h * fq * Math.sqrt(1 + 0.0004 * h * h));
        n++;
      }
      if (n && sum / n > perHarmonic * 0.45) notOctaveDown = false;
    }
    const margin = post.sharp(f) / Math.max(neighbours, 1e-12);
    return { margin, grew: grewBy > 1.25, grewBy, notOctaveUp, notOctaveDown, strength: s };
  }
}

/**
 * The setup: from a recording of one known note, the piano's tuning in cents (−50…+50) — the
 * offset at which that note's harmonics are strongest.
 */
export function estimateTuning(samples: Float32Array, sampleRate: number, pitch: number): number {
  // a long window after the attack: fine frequency resolution
  const start = Math.round(0.05 * sampleRate);
  const n = Math.min(samples.length - start, Math.round(0.4 * sampleRate));
  if (n < 1024) return 0;
  const x = samples.subarray(start, start + n);
  const win = hann(n);
  let best = { cents: 0, s: -1 };
  for (let cents = -50; cents <= 50; cents += 2) {
    const f = midiToHz(pitch, cents);
    let s = 0;
    for (let h = 1; h <= 4; h++) s += goertzel(x, f * h * Math.sqrt(1 + 0.0004 * h * h), sampleRate, win);
    if (s > best.s) best = { cents, s };
  }
  return best.cents;
}

/** the setup: mean square of a recording of the quiet room */
export function measureNoise(samples: Float32Array): number {
  // the quietest 50 ms stretches, so a cough does not set the floor
  const hop = 2048;
  const levels: number[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let e = 0;
    for (let k = i; k < i + hop; k++) e += samples[k] * samples[k];
    levels.push(e / hop);
  }
  levels.sort((a, b) => a - b);
  return levels.length ? levels[Math.floor(levels.length * 0.3)] : 1e-7;
}
