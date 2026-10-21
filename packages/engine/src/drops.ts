/**
 * Suspense and release (plan P4.3). A "drop" is a downbeat where the music arrives somewhere big.
 * Before it the scene builds up (darkens, the light narrows, the aura gathers toward the centre);
 * on the downbeat a burst releases. Pure functions of song time, so export stays deterministic.
 *
 * Where drops come from:
 *   - manual markers (the timeline inspector), snapped to the nearest downbeat — they win
 *   - else song sections the learner reviewed (P5.3): the drop lands where the climactic section
 *     starts, so moving a section boundary moves the drop
 *   - otherwise automatic: the analysis' climax cue, moved to the downbeat at or just before it
 * Automatic detection is a guess (§7.1), which is why markers exist.
 */
import type { Timeline } from '@keysutra/timeline-schema';

export interface Drop {
  /** song seconds of the downbeat */
  t: number;
  /** song seconds the build-up starts (N beats earlier) */
  buildStart: number;
  source: 'marker' | 'section' | 'auto';
}

export const BUILD_BEATS = 4;
export const BURST_SEC = 1.6;

const downbeats = (tl: Timeline) => tl.beats.filter((b) => b.beat === 1).map((b) => b.t);

function nearest(xs: number[], t: number): number {
  let best = xs[0];
  for (const x of xs) if (Math.abs(x - t) < Math.abs(best - t)) best = x;
  return best;
}

/** the beat time `n` beats before `t` on the grid (extrapolated at the start) */
function beatsBefore(tl: Timeline, t: number, n: number): number {
  const ts = tl.beats.map((b) => b.t);
  let i = ts.findIndex((x) => Math.abs(x - t) < 1e-6);
  if (i < 0) i = ts.findIndex((x) => x > t) - 1;
  if (i - n >= 0) return ts[i - n];
  const spb = ts.length > 1 ? ts[1] - ts[0] : 60 / (tl.meta.bpm || 120);
  return t - n * spb;
}

export function dropSchedule(tl: Timeline, markers?: number[], buildBeats = BUILD_BEATS, sectionStarts?: number[]): Drop[] {
  const downs = downbeats(tl);
  if (!downs.length) return [];
  let times: { t: number; source: Drop['source'] }[];
  const climax = tl.cues.find((c) => c.kind === 'climax');
  if (markers && markers.length) {
    times = [...new Set(markers.map((m) => nearest(downs, m)))].map((t) => ({ t, source: 'marker' as const }));
  } else if (sectionStarts && sectionStarts.length > 1 && climax) {
    // the start of the section the climax falls in (never the song's first section: no build-up)
    const inner = sectionStarts.slice(1).filter((t) => t <= climax.t + 1e-6);
    const start = inner.length ? inner[inner.length - 1] : sectionStarts[1];
    times = [{ t: nearest(downs, start), source: 'section' }];
  } else {
    if (!climax) return [];
    // the downbeat at or just before the climax note (a climax mid-bar still lands on its bar)
    const before = downs.filter((d) => d <= climax.t + 1e-6);
    times = [{ t: before.length ? before[before.length - 1] : downs[0], source: 'auto' }];
  }
  return times
    .sort((a, b) => a.t - b.t)
    .map(({ t, source }) => ({ t, buildStart: beatsBefore(tl, t, buildBeats), source }));
}

export interface DropState {
  /** 0 → 1 over the build-up, 0 outside it */
  build: number;
  /** 1 on the downbeat, decaying to 0 over BURST_SEC */
  burst: number;
  /** seconds since the current burst started (−1 when none) */
  burstAge: number;
  /** drop being built toward or released */
  drop: Drop | null;
}

export function dropState(t: number, drops: Drop[]): DropState {
  for (const d of drops) {
    if (t >= d.buildStart && t < d.t) {
      const x = (t - d.buildStart) / (d.t - d.buildStart);
      return { build: x * x * (3 - 2 * x), burst: 0, burstAge: -1, drop: d };
    }
    if (t >= d.t && t < d.t + BURST_SEC) {
      const age = t - d.t;
      return { build: 0, burst: Math.exp(-age * 2.6), burstAge: age, drop: d };
    }
  }
  return { build: 0, burst: 0, burstAge: -1, drop: null };
}
