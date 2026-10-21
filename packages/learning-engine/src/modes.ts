/**
 * The three learning modes, as pure state machines driven by song time. No DOM, no audio, no clocks:
 * the app feeds them time and key presses, which keeps them deterministic and unit-testable.
 *
 *  - Learn:    SectionLooper      plays a section once, N times or forever (hands-off demonstration)
 *  - Practise: WaitModeSession    guide lights; time stops at each note until the right key(s) are pressed
 *  - Test:     LiveTestSession    no guide; presses are scored live against the timeline as it runs
 */
import type { TimelineNote } from '@keysutra/timeline-schema';

// ---------------------------------------------------------------------------------------- Learn

export type LoopCount = number | 'infinite';

export type LoopAction = { kind: 'continue' } | { kind: 'restart'; seekTo: number; pass: number } | { kind: 'done' };

/** Decides when a section playback should jump back to its start or stop. */
export class SectionLooper {
  pass = 1;

  constructor(
    readonly start: number,
    readonly end: number,
    readonly count: LoopCount,
  ) {}

  get total(): number | null {
    return this.count === 'infinite' ? null : this.count;
  }

  /** call every frame with the current song time */
  update(t: number): LoopAction {
    if (t < this.end) return { kind: 'continue' };
    if (this.count === 'infinite' || this.pass < this.count) {
      this.pass += 1;
      return { kind: 'restart', seekTo: this.start, pass: this.pass };
    }
    return { kind: 'done' };
  }
}

// ---------------------------------------------------------------------------------------- shared

export interface OnsetGroup {
  /** song time of the (first) onset */
  time: number;
  pitches: number[];
  noteIds: number[];
}

/** Notes whose onsets fall within `toleranceSec` of each other form one chord/onset group. */
export function groupOnsets(notes: TimelineNote[], toleranceSec = 0.035): OnsetGroup[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const groups: OnsetGroup[] = [];
  for (const n of sorted) {
    const last = groups[groups.length - 1];
    if (last && n.start - last.time <= toleranceSec) {
      if (!last.pitches.includes(n.pitch)) last.pitches.push(n.pitch);
      last.noteIds.push(n.id);
    } else {
      groups.push({ time: n.start, pitches: [n.pitch], noteIds: [n.id] });
    }
  }
  return groups;
}

export type NoteOutcome = 'correct' | 'early' | 'late' | 'missed';

// ---------------------------------------------------------------------------------------- Practise

export type PressFeedback = 'correct' | 'wrong' | 'repeat' | 'ignored';

export interface WaitModeStats {
  groupsTotal: number;
  groupsDone: number;
  /** groups completed with no wrong press while waiting */
  cleanGroups: number;
  correctPresses: number;
  wrongPresses: number;
}

/**
 * Practise mode: song time runs normally until the next onset reaches the keys, then stops ("waiting")
 * until every key of that onset is pressed. Wrong keys are counted but never skip a note.
 */
export class WaitModeSession {
  time: number;
  state: 'running' | 'waiting' | 'finished' = 'running';
  private idx = 0;
  private pressed = new Set<number>();
  private wrongThisGroup = 0;
  readonly stats: WaitModeStats;
  /** per-group result, for the progress timeline */
  readonly groupResult: ('pending' | 'clean' | 'withErrors')[];

  constructor(
    readonly groups: OnsetGroup[],
    readonly start: number,
    readonly end: number,
    /**
     * follow-me: a key of the next note pressed before the music gets there jumps straight to it,
     * so the music follows a learner who plays faster as well as slower than the tempo setting
     */
    readonly eager = false,
  ) {
    this.time = start;
    this.stats = { groupsTotal: groups.length, groupsDone: 0, cleanGroups: 0, correctPresses: 0, wrongPresses: 0 };
    this.groupResult = groups.map(() => 'pending');
    if (!groups.length) this.state = 'finished';
  }

  get current(): OnsetGroup | undefined {
    return this.groups[this.idx];
  }

  /** pitches still to press for the current onset (empty unless waiting) */
  get awaiting(): number[] {
    if (this.state !== 'waiting' || !this.current) return [];
    return this.current.pitches.filter((p) => !this.pressed.has(p));
  }

  /** advance song time by dt (song seconds, i.e. already scaled by tempo) */
  advance(dt: number): void {
    if (this.state === 'waiting') return;
    if (this.state === 'finished') {
      this.time = Math.min(this.end, this.time + dt);
      return;
    }
    const next = this.current;
    const t = this.time + dt;
    if (next && t >= next.time) {
      this.time = next.time;
      this.state = 'waiting';
      this.pressed.clear();
      this.wrongThisGroup = 0;
    } else {
      this.time = t;
      if (!next && t >= this.end) this.state = 'finished';
    }
  }

  press(pitch: number): PressFeedback {
    if (this.eager && this.state === 'running' && this.current?.pitches.includes(pitch)) {
      this.time = this.current.time;
      this.state = 'waiting';
      this.pressed.clear();
      this.wrongThisGroup = 0;
    }
    if (this.state !== 'waiting' || !this.current) return 'ignored';
    const group = this.current;
    if (!group.pitches.includes(pitch)) {
      this.wrongThisGroup += 1;
      this.stats.wrongPresses += 1;
      return 'wrong';
    }
    if (this.pressed.has(pitch)) return 'repeat';
    this.pressed.add(pitch);
    this.stats.correctPresses += 1;
    if (group.pitches.every((p) => this.pressed.has(p))) {
      this.groupResult[this.idx] = this.wrongThisGroup === 0 ? 'clean' : 'withErrors';
      if (this.wrongThisGroup === 0) this.stats.cleanGroups += 1;
      this.stats.groupsDone += 1;
      this.idx += 1;
      this.state = this.idx >= this.groups.length ? 'finished' : 'running';
      // nudge past the onset so the satisfied notes start sliding into the keys
      this.time += 1e-3;
    }
    return 'correct';
  }
}

// ---------------------------------------------------------------------------------------- Test

export interface LiveTestOptions {
  /** |offset| within this (real seconds) counts as on time */
  perfectSec: number;
  /** |offset| within this (real seconds) still counts as the right note, early or late */
  acceptSec: number;
}

export const DEFAULT_LIVE_TEST: LiveTestOptions = { perfectSec: 0.09, acceptSec: 0.22 };

export interface LiveTestCounts {
  total: number;
  correct: number;
  early: number;
  late: number;
  missed: number;
  wrong: number;
  pending: number;
}

export interface PressResult {
  kind: 'correct' | 'early' | 'late' | 'wrong';
  noteId?: number;
  /** song seconds, negative = early */
  offset?: number;
}

/**
 * Test mode: the timeline runs at the chosen tempo with no guide. Each press is matched to the
 * nearest unplayed expected note of the same pitch inside the accept window; otherwise it is wrong.
 * Notes whose window has passed without a matching press become missed.
 */
export class LiveTestSession {
  readonly outcome = new Map<number, NoteOutcome>();
  readonly wrongPresses: { time: number; pitch: number }[] = [];
  private readonly notes: TimelineNote[];

  /**
   * @param rate tempo scale (0.5 = half speed). Windows are in real seconds, so they are scaled into
   *             song seconds: at half speed a 0.2 s real window covers 0.1 s of song time.
   */
  constructor(
    notes: TimelineNote[],
    readonly rate = 1,
    readonly opts: LiveTestOptions = DEFAULT_LIVE_TEST,
  ) {
    this.notes = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  }

  private get accept() {
    return this.opts.acceptSec * this.rate;
  }
  private get perfect() {
    return this.opts.perfectSec * this.rate;
  }

  press(pitch: number, songTime: number): PressResult {
    let best: TimelineNote | undefined;
    let bestDelta = Infinity;
    for (const n of this.notes) {
      if (n.start > songTime + this.accept) break;
      // "missed" is provisional: a press whose own timestamp is inside the window still claims the
      // note even if it is processed late (the sweep may have run first on a busy page)
      const o = this.outcome.get(n.id);
      if (n.pitch !== pitch || (o !== undefined && o !== 'missed')) continue;
      const d = Math.abs(songTime - n.start);
      if (d <= this.accept && d < bestDelta) {
        best = n;
        bestDelta = d;
      }
    }
    if (!best) {
      this.wrongPresses.push({ time: songTime, pitch });
      return { kind: 'wrong' };
    }
    const offset = songTime - best.start;
    const kind: NoteOutcome = Math.abs(offset) <= this.perfect ? 'correct' : offset < 0 ? 'early' : 'late';
    this.outcome.set(best.id, kind);
    return { kind, noteId: best.id, offset };
  }

  /** mark notes whose window has fully passed as missed; returns the newly missed ids */
  sweep(songTime: number): number[] {
    const missed: number[] = [];
    for (const n of this.notes) {
      if (n.start + this.accept >= songTime) break;
      if (!this.outcome.has(n.id)) {
        this.outcome.set(n.id, 'missed');
        missed.push(n.id);
      }
    }
    return missed;
  }

  get counts(): LiveTestCounts {
    const c: LiveTestCounts = { total: this.notes.length, correct: 0, early: 0, late: 0, missed: 0, wrong: this.wrongPresses.length, pending: 0 };
    for (const n of this.notes) {
      const o = this.outcome.get(n.id);
      if (!o) c.pending += 1;
      else c[o] += 1;
    }
    return c;
  }

  /** right notes / (expected notes + wrong presses); wrong presses cost accuracy */
  get accuracy(): number {
    const c = this.counts;
    const hit = c.correct + c.early + c.late;
    return c.total + c.wrong === 0 ? 0 : hit / (c.total + c.wrong);
  }

  /** share of right notes that were on time */
  get timing(): number {
    const c = this.counts;
    const hit = c.correct + c.early + c.late;
    return hit === 0 ? 0 : c.correct / hit;
  }

  isFinished(songTime: number): boolean {
    const last = this.notes[this.notes.length - 1];
    return !last || songTime > last.start + this.accept;
  }
}

// ---------------------------------------------------------------------------------------- Rhythm

export interface LiveRhythmOptions {
  /** accept window as a share of a beat (real time), clamped to [minSec, maxSec] */
  beatShare: number;
  minSec: number;
  maxSec: number;
  /** presses closer than this (real seconds) are one tap, so a mashed chord counts once */
  collapseSec: number;
}

export const DEFAULT_LIVE_RHYTHM: LiveRhythmOptions = { beatShare: 0.15, minSec: 0.04, maxSec: 0.15, collapseSec: 0.03 };

export interface LiveRhythmCounts {
  total: number;
  correct: number;
  early: number;
  late: number;
  missed: number;
  extra: number;
  pending: number;
}

/**
 * Rhythm-only test (plan L3.2): the targets are onset groups (a chord is one target), pitch is
 * ignored, any key counts. The accept window is 15% of a beat at the played tempo, between 40 and
 * 150 ms; inside half of it is on time.
 */
export class LiveRhythmSession {
  readonly outcome: NoteOutcome[];
  /** real-time offsets (ms, negative = early) of matched taps */
  readonly offsetsMs: number[] = [];
  readonly extras: number[] = [];
  private lastTapSong = -Infinity;
  /** accept window in real seconds */
  readonly windowSec: number;

  constructor(
    readonly groups: OnsetGroup[],
    /** tempo scale; song seconds = real seconds × rate */
    readonly rate: number,
    beatSec: number,
    readonly opts: LiveRhythmOptions = DEFAULT_LIVE_RHYTHM,
  ) {
    this.outcome = groups.map(() => undefined as unknown as NoteOutcome);
    const realBeat = beatSec / rate;
    this.windowSec = Math.min(opts.maxSec, Math.max(opts.minSec, realBeat * opts.beatShare));
  }

  /** matched already ("missed" stays claimable by a tap whose timestamp is inside the window) */
  private done(i: number) {
    return this.outcome[i] !== undefined && this.outcome[i] !== 'missed';
  }

  /** a tap at song time t (any key) */
  tap(songTime: number): { kind: 'correct' | 'early' | 'late' | 'extra' | 'collapsed'; group?: number; offsetMs?: number } {
    if (songTime - this.lastTapSong < this.opts.collapseSec * this.rate) return { kind: 'collapsed' };
    this.lastTapSong = songTime;
    const accept = this.windowSec * this.rate;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.groups.length; i++) {
      const g = this.groups[i];
      if (g.time > songTime + accept) break;
      if (this.done(i)) continue;
      const d = Math.abs(songTime - g.time);
      if (d <= accept && d < bestD) {
        best = i;
        bestD = d;
      }
    }
    if (best < 0) {
      this.extras.push(songTime);
      return { kind: 'extra' };
    }
    const offsetMs = ((songTime - this.groups[best].time) / this.rate) * 1000;
    const kind: NoteOutcome = Math.abs(offsetMs) <= (this.windowSec * 1000) / 2 ? 'correct' : offsetMs < 0 ? 'early' : 'late';
    this.outcome[best] = kind;
    this.offsetsMs.push(offsetMs);
    return { kind, group: best, offsetMs };
  }

  sweep(songTime: number): number[] {
    const accept = this.windowSec * this.rate;
    const missed: number[] = [];
    this.groups.forEach((g, i) => {
      if (this.outcome[i] === undefined && g.time + accept < songTime) {
        this.outcome[i] = 'missed';
        missed.push(i);
      }
    });
    return missed;
  }

  get counts(): LiveRhythmCounts {
    const c: LiveRhythmCounts = { total: this.groups.length, correct: 0, early: 0, late: 0, missed: 0, extra: this.extras.length, pending: 0 };
    for (const o of this.outcome) {
      if (o === undefined) c.pending += 1;
      else c[o] += 1;
    }
    return c;
  }

  /** targets hit (early/late included) / (targets + extra taps) */
  get accuracy(): number {
    const c = this.counts;
    const hit = c.correct + c.early + c.late;
    return c.total + c.extra === 0 ? 0 : hit / (c.total + c.extra);
  }

  get timing(): number {
    const c = this.counts;
    const hit = c.correct + c.early + c.late;
    return hit === 0 ? 0 : c.correct / hit;
  }

  /** mean offset of matched taps (ms): negative = rushing, positive = dragging */
  get meanOffsetMs(): number {
    return this.offsetsMs.length ? this.offsetsMs.reduce((a, b) => a + b, 0) / this.offsetsMs.length : 0;
  }

  isFinished(songTime: number): boolean {
    const last = this.groups[this.groups.length - 1];
    return !last || songTime > last.time + this.windowSec * this.rate;
  }
}

// ---------------------------------------------------------------------------------------- Follow me

export interface FollowMeTiming {
  /** your speed relative to the written tempo (0.6 = you played at 60 %) */
  tempoRatio: number;
  /** gaps between consecutive notes that matched the written rhythm at your own tempo */
  onTime: number;
  total: number;
  /** onTime / total (1 when there is a single note) */
  timing: number;
  /** per gap: played / expected-at-your-tempo (1 = exact) */
  ratios: number[];
}

/**
 * Follow-me test (plan L3.6): the timeline waits for you, so there is no fixed tempo to be early or
 * late against. Instead the rhythm is judged at *your* tempo: each gap between notes is compared
 * with the written gap scaled by your median speed. A gap counts as on time within ±25 % (and at
 * least ±60 ms, so very short notes are not over-judged).
 *
 * @param expectedSongSec onset of each note group, song seconds
 * @param playedHostMs    when you played each group (host ms), same length
 */
export function followMeTiming(expectedSongSec: number[], playedHostMs: number[], tolerance = 0.25, minMs = 60): FollowMeTiming {
  const n = Math.min(expectedSongSec.length, playedHostMs.length);
  const pairs: { e: number; a: number }[] = [];
  for (let i = 1; i < n; i++) {
    const e = (expectedSongSec[i] - expectedSongSec[i - 1]) * 1000;
    const a = playedHostMs[i] - playedHostMs[i - 1];
    if (e > 1) pairs.push({ e, a });
  }
  if (!pairs.length) return { tempoRatio: 1, onTime: 0, total: 0, timing: 1, ratios: [] };
  const speeds = pairs.map((p) => p.a / p.e).sort((x, y) => x - y);
  const k = speeds[speeds.length >> 1]; // ms played per written ms (2 = half speed)
  const ratios = pairs.map((p) => p.a / (p.e * k));
  const onTime = pairs.filter((p) => Math.abs(p.a - p.e * k) <= Math.max(tolerance * p.e * k, minMs)).length;
  return { tempoRatio: 1 / k, onTime, total: pairs.length, timing: onTime / pairs.length, ratios };
}
