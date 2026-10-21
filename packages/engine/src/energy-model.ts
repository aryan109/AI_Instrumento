/**
 * Performance Mode energy (plan P4.2), the CPU half: turns note events into GPU instances.
 * Pure (no three.js) so it is unit-testable and identical for both sources:
 *   - timeline (export): events are the song's notes, time = song seconds → deterministic
 *   - live (MIDI / virtual keys): events are presses, time = wall-clock seconds
 *
 * Instances: pillar (rises from a held key), ripple (spreads on the keybed at the onset), arc
 * (joins the outer notes of a chord), aura sprite (drifts up; count follows velocity and density).
 * Velocity sets brightness, chord width sets the arc spread, note density thins or fills the aura.
 */

export interface EnergyEvent {
  /** stable id (note id, or a press counter) — seeds the aura so frames are reproducible */
  id: number;
  pitch: number;
  /** key x position in highway space and key width */
  x: number;
  w: number;
  velocity: number;
  /** onset and release, same clock as `time` (release = Infinity while held) */
  t0: number;
  t1: number;
  color: [number, number, number];
}

export interface EnergySettings {
  pillars: boolean;
  ripples: boolean;
  arcs: boolean;
  /** 0–1 aura amount */
  aura: number;
  intensity: number;
  /** 0–1 background rain streaks (Monsoon pack) */
  rain: number;
  /** 0–1 small fireworks above loud notes (Festival pack) */
  sparkle: number;
}

export const DEFAULT_ENERGY: EnergySettings = { pillars: true, ripples: true, arcs: true, aura: 0.7, intensity: 1, rain: 0, sparkle: 0 };

export const KIND = { pillar: 0, ripple: 1, arc: 2, aura: 3, burst: 4, rain: 5, sparkle: 6 } as const;
/** at most this many rain streaks at rain = 1 */
export const RAIN_STREAKS = 90;
/** sparkle sprites per loud note at sparkle = 1 */
export const SPARKLE_SPRITES = 14;
/** sprites released on a drop */
export const BURST_SPRITES = 72;
export const MAX_ENERGY = 384;
/** floats per instance: (x, w, t0, t1) (velocity, kind, seed, x2) (r, g, b, intensity) */
export const STRIDE = 12;

export const LIFE = { pillarAfter: 1.4, ripple: 1.6, arc: 0.9, aura: 1.8 } as const;
/** onsets closer than this form one chord */
export const CHORD_SEC = 0.04;

/** deterministic hash in [0, 1) */
export function hash01(a: number, b: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export interface EnergyFrame {
  data: Float32Array;
  count: number;
  /** counts per kind, for tests and the HUD */
  pillars: number;
  ripples: number;
  arcs: number;
  aura: number;
  burst: number;
  rain: number;
  sparkle: number;
}

/**
 * Build the instances visible at `time`. `density` is notes per second around now (the aura thins
 * out in dense passages so it never turns into fog).
 */
/** a drop being released (P4.3): where, when, and in which colour */
export interface EnergyBurst {
  t: number;
  x: number;
  color: [number, number, number];
}

/** what the stage looks like right now: the visible key range (world x) and a drop being released */
export interface EnergyStage {
  xLo?: number;
  xHi?: number;
  burst?: EnergyBurst;
  /** rain colour */
  rainColor?: [number, number, number];
}

export function energyFrame(
  time: number,
  events: EnergyEvent[],
  settings: EnergySettings = DEFAULT_ENERGY,
  out: Float32Array = new Float32Array(MAX_ENERGY * STRIDE),
  stage: EnergyStage = {},
): EnergyFrame {
  const burst = stage.burst;
  let n = 0;
  const f: EnergyFrame = { data: out, count: 0, pillars: 0, ripples: 0, arcs: 0, aura: 0, burst: 0, rain: 0, sparkle: 0 };
  const push = (x: number, w: number, t0: number, t1: number, v: number, kind: number, seed: number, x2: number, c: [number, number, number], intensity: number) => {
    if (n >= MAX_ENERGY) return false;
    out.set([x, w, t0, t1, v, kind, seed, x2, c[0], c[1], c[2], intensity * settings.intensity], n * STRIDE);
    n += 1;
    return true;
  };
  // the drop burst first, so it is never squeezed out by a dense passage
  if (burst && time >= burst.t && time - burst.t < 1.6) {
    for (let s = 0; s < BURST_SPRITES; s++) if (push(burst.x, 0, burst.t, burst.t, 1, KIND.burst, 7001 + s, hash01(s, 91), burst.color, 2.0)) f.burst += 1;
  }
  // rain: each streak k falls with its own period; its phase is a pure function of time
  if (settings.rain > 0 && stage.xLo !== undefined && stage.xHi !== undefined) {
    const n = Math.round(RAIN_STREAKS * settings.rain);
    const c = stage.rainColor ?? [0.6, 0.8, 1];
    for (let k = 0; k < n; k++) {
      const period = 0.9 + hash01(k, 2) * 0.9;
      const phase = (((time + hash01(k, 3) * period) / period) % 1 + 1) % 1;
      const x = stage.xLo + hash01(k, 1) * (stage.xHi - stage.xLo);
      if (push(x, 0.02, time - phase * period, time - phase * period + period, 0.3, KIND.rain, 9000 + k, period, c, 0.25 + 0.2 * hash01(k, 4))) f.rain += 1;
    }
  }
  const started = events.filter((e) => e.t0 <= time);
  const recent = started.filter((e) => time - e.t0 < 2.5);
  const density = recent.length / 2.5;

  for (const e of started) {
    const v = e.velocity / 127;
    if (settings.pillars && time - e.t1 < LIFE.pillarAfter && push(e.x, e.w, e.t0, e.t1, v, KIND.pillar, e.id, 0, e.color, 0.6 + 0.9 * v)) f.pillars += 1;
    if (settings.ripples && time - e.t0 < LIFE.ripple && push(e.x, e.w, e.t0, e.t1, v, KIND.ripple, e.id, 0, e.color, 0.5 + 0.7 * v)) f.ripples += 1;
  }

  // chords: onsets within CHORD_SEC; one arc from the lowest to the highest note (its width = spread)
  if (settings.arcs) {
    const live = started.filter((e) => time - e.t0 < LIFE.arc).sort((a, b) => a.t0 - b.t0 || a.x - b.x);
    for (let i = 0; i < live.length; ) {
      let j = i + 1;
      while (j < live.length && live[j].t0 - live[i].t0 <= CHORD_SEC) j++;
      if (j - i >= 2) {
        const group = live.slice(i, j).sort((a, b) => a.x - b.x);
        const lo = group[0];
        const hi = group[group.length - 1];
        const v = Math.max(...group.map((g) => g.velocity)) / 127;
        if (push(lo.x, hi.x - lo.x, lo.t0, lo.t0, v, KIND.arc, lo.id, hi.x, hi.color, 0.6 + 0.8 * v)) f.arcs += 1;
      }
      i = j;
    }
  }

  // aura: per note 1–6 sprites by velocity, scaled down when the passage is dense
  if (settings.aura > 0) {
    const thin = 1 / (1 + Math.max(0, density - 4) * 0.25);
    for (const e of recent) {
      if (time - e.t0 >= LIFE.aura) continue;
      const v = e.velocity / 127;
      const k = Math.round((1 + 5 * v) * settings.aura * thin);
      for (let s = 0; s < k; s++) if (push(e.x, e.w, e.t0, e.t1, v, KIND.aura, e.id * 16 + s, hash01(e.id, s), e.color, 0.4 + 0.6 * v)) f.aura += 1;
    }
  }
  // sparkle: a small firework above every loud note (velocity ≥ 96)
  if (settings.sparkle > 0) {
    const k = Math.round(SPARKLE_SPRITES * settings.sparkle);
    for (const e of started) {
      if (e.velocity < 96 || time - e.t0 >= 1.3) continue;
      for (let s = 0; s < k; s++) if (push(e.x, e.w, e.t0, e.t1, e.velocity / 127, KIND.sparkle, e.id * 32 + s, hash01(e.id, s + 50), e.color, 1)) f.sparkle += 1;
    }
  }
  f.count = n;
  return f;
}
