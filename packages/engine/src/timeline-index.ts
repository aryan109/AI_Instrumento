import type { Timeline, TimelineCue, TimelineNote } from '@instrumento/timeline-schema';

/** first index i with arr[i] >= x (arr sorted ascending by key) */
export function lowerBound<T>(arr: T[], x: number, key: (v: T) => number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(arr[mid]) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const catmull = (p0: number, p1: number, p2: number, p3: number, u: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);

/** Fast time-based queries over a timeline. Pure: every answer depends only on t. */
export class TimelineIndex {
  readonly notes: TimelineNote[];
  private readonly maxDuration: number;
  private readonly byPitch = new Map<number, TimelineNote[]>();
  private readonly fxCues: TimelineCue[];

  constructor(readonly timeline: Timeline) {
    this.notes = [...timeline.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    this.maxDuration = this.notes.reduce((m, n) => Math.max(m, n.end - n.start), 0);
    for (const n of this.notes) {
      const list = this.byPitch.get(n.pitch) ?? [];
      list.push(n);
      this.byPitch.set(n.pitch, list);
    }
    this.fxCues = timeline.cues.filter((c) => c.kind !== 'phraseStart');
  }

  /** notes with start <= t + ahead and end + tail > t */
  notesAround(t: number, tail = 0, ahead = 0): TimelineNote[] {
    const hi = lowerBound(this.notes, t + ahead + 1e-9, (n) => n.start);
    const out: TimelineNote[] = [];
    for (let i = hi - 1; i >= 0; i--) {
      const n = this.notes[i];
      if (n.start < t - this.maxDuration - tail) break;
      if (n.end + tail > t) out.push(n);
    }
    return out;
  }

  /** latest note on this pitch that started at or before t */
  lastNoteOnPitch(pitch: number, t: number): TimelineNote | undefined {
    const list = this.byPitch.get(pitch);
    if (!list) return undefined;
    const i = lowerBound(list, t + 1e-9, (n) => n.start) - 1;
    return i >= 0 ? list[i] : undefined;
  }

  pitches(): number[] {
    return [...this.byPitch.keys()];
  }

  camera(t: number): { center: number; span: number } {
    const cam = this.timeline.camera;
    if (cam.length === 0) {
      const { pitchMin, pitchMax } = this.timeline.meta;
      return { center: (pitchMin + pitchMax) / 2, span: Math.max(20, pitchMax - pitchMin + 4) };
    }
    if (t <= cam[0].t) return cam[0];
    if (t >= cam[cam.length - 1].t) return cam[cam.length - 1];
    const i = lowerBound(cam, t, (k) => k.t) - 1;
    const k0 = cam[Math.max(0, i - 1)];
    const k1 = cam[i];
    const k2 = cam[i + 1];
    const k3 = cam[Math.min(cam.length - 1, i + 2)];
    const u = (t - k1.t) / (k2.t - k1.t);
    return {
      center: catmull(k0.center, k1.center, k2.center, k3.center, u),
      span: catmull(k0.span, k1.span, k2.span, k3.span, u),
    };
  }

  dynamics(t: number): number {
    const { t0, dt, values } = this.timeline.dynamics;
    if (!values.length) return 0.5;
    const x = Math.min(values.length - 1, Math.max(0, (t - t0) / dt));
    const i = Math.floor(x);
    const j = Math.min(values.length - 1, i + 1);
    return values[i] + (values[j] - values[i]) * (x - i);
  }

  /** effect cues whose time lies in (t - window, t] */
  recentCues(t: number, window: number, kinds?: TimelineCue['kind'][]): TimelineCue[] {
    const cues = kinds ? this.timeline.cues : this.fxCues;
    const hi = lowerBound(cues, t + 1e-9, (c) => c.t);
    const out: TimelineCue[] = [];
    for (let i = hi - 1; i >= 0 && cues[i].t > t - window; i--) {
      if (!kinds || kinds.includes(cues[i].kind)) out.push(cues[i]);
    }
    return out;
  }

  /** beats between t - behind and t + ahead */
  beatsAround(t: number, behind: number, ahead: number) {
    const beats = this.timeline.beats;
    const lo = lowerBound(beats, t - behind, (b) => b.t);
    const out = [];
    for (let i = lo; i < beats.length && beats[i].t <= t + ahead; i++) out.push(beats[i]);
    return out;
  }
}
