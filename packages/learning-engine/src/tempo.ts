/**
 * Practice tempo transforms (plan L2.4, Master Doc §4.5).
 *
 *  - original:        the song's own tempo map, scaled by the tempo slider (what the app always did)
 *  - simplifiedFixed: one steady BPM for beginners. Every beat of the song's beat grid gets the same
 *                     length, so rubato, ritardandos and tempo changes disappear while every note
 *                     keeps its position in the bar. Always labelled in the UI.
 *
 * Pure: returns a new Timeline; the original is never modified.
 */
import type { Timeline } from '@keysutra/timeline-schema';
import { BeatClock } from '@keysutra/music-core';

export type TempoMode = 'original' | 'simplifiedFixed';

/** the song's tempo really varies (more than ±3% around the median beat) */
export function hasTempoChanges(timeline: Timeline): boolean {
  const ts = timeline.beats.map((b) => b.t);
  if (ts.length < 3) return false;
  const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
  const med = d[d.length >> 1];
  return d[0] < med * 0.97 || d[d.length - 1] > med * 1.03;
}

/** median BPM of the beat grid (what a steady version should feel like) */
export function medianBpm(timeline: Timeline): number {
  const ts = timeline.beats.map((b) => b.t);
  if (ts.length < 2) return timeline.meta.bpm || 120;
  const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
  return 60 / d[d.length >> 1];
}

export function simplifyTempo(timeline: Timeline, bpm = medianBpm(timeline)): Timeline {
  const clock = new BeatClock(timeline.beats, timeline.meta.bpm);
  const spb = 60 / bpm;
  const origin = timeline.beats[0]?.t ?? 0;
  const map = (t: number) => origin + clock.toBeats(t) * spb;
  const r = (x: number) => Math.round(x * 1e6) / 1e6;
  const m = timeline.meta;
  const avgSpb = timeline.beats.length > 1 ? (timeline.beats[timeline.beats.length - 1].t - origin) / (timeline.beats.length - 1) : spb;
  return {
    ...timeline,
    meta: {
      ...m,
      bpm,
      durationSec: r(map(m.durationSec)),
      trimStart: r(map(m.trimStart)),
      trimEnd: r(map(m.trimEnd)),
      firstNote: r(map(m.firstNote)),
      lastNote: r(map(m.lastNote)),
    },
    notes: timeline.notes.map((n) => ({ ...n, start: r(map(n.start)), end: r(map(n.end)), keyUp: r(map(n.keyUp)) })),
    beats: timeline.beats.map((b) => ({ ...b, t: r(map(b.t)) })),
    phrases: timeline.phrases.map((p) => ({ ...p, start: r(map(p.start)), end: r(map(p.end)) })),
    dynamics: { ...timeline.dynamics, t0: r(map(timeline.dynamics.t0)), dt: timeline.dynamics.dt * (spb / avgSpb) },
    camera: timeline.camera.map((c) => ({ ...c, t: r(map(c.t)) })),
    cues: timeline.cues.map((c) => ({ ...c, t: r(map(c.t)) })),
  };
}

export function applyTempoMode(timeline: Timeline, mode: TempoMode): Timeline {
  return mode === 'simplifiedFixed' ? simplifyTempo(timeline) : timeline;
}
