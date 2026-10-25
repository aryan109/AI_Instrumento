/**
 * Drives one learning run (Learn / Practise / Test) for one section. Framework-free: the page calls
 * start/stop/press/release on input and frame(now) every animation frame, and renders `ui`.
 *
 * Clocks: Learn uses the audio-clocked PerformancePlayer (it plays the song). Practise and Test use
 * performance.now(), the same domain as Web MIDI event timestamps and virtual-key presses.
 */
import * as Tone from 'tone';
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import type { PerformancePlayer, PianoChain } from '@keysutra/audio';
import { midiToFreq, velocityGain } from '@keysutra/audio';
import type { LiveOverlay, LivePulse, NoteStateName } from '@keysutra/engine';
import {
  LiveTestSession,
  LiveRhythmSession,
  SectionLooper,
  PracticeClock,
  metronomeClicks,
  WaitModeSession,
  followMeTiming,
  groupOnsets,
  criticalNoteIds,
  type LearnSection,
  type LiveRhythmCounts,
  type LiveTestCounts,
  type LoopCount,
  type NoteOutcome,
  type WaitModeStats,
} from '@keysutra/learning-engine';
import type { LearnMode, LearnResult } from '@keysutra/storage';

export type RunState = 'idle' | 'countIn' | 'running' | 'finished';

export interface RunnerUi {
  state: RunState;
  mode: LearnMode;
  /** current loop pass (Learn/Practise) */
  pass: number;
  passes: number | null;
  /** big overlay text: count-in number, "Play E4", … */
  callout: string;
  /** song time (for sheet cursor / timeline playhead) */
  time: number;
  /** practise */
  awaiting: number[];
  practise?: WaitModeStats;
  groupResult?: ('pending' | 'clean' | 'withErrors')[];
  /** test */
  test?: LiveTestCounts;
  accuracy?: number;
  timing?: number;
  outcomes?: Map<number, NoteOutcome>;
  wrongPresses?: { time: number; pitch: number }[];
  /** rhythm */
  rhythm?: LiveRhythmCounts;
  meanOffsetMs?: number;
  /** last press feedback, for flashing */
  lastFeedback?: { pitch: number; ok: boolean; at: number };
  /** follow-me test running */
  followMe?: boolean;
  /** practise: 0 = glowing key only, 1 = note name, 2 = note name + where to find it */
  hintLevel?: 0 | 1 | 2;
  /** test / rhythm: timing of the last matched press, for the hit marker */
  lastHit?: { kind: 'correct' | 'early' | 'late'; offsetMs: number; at: number };
}

const timedMode = (m: LearnMode) => m === 'test' || m === 'rhythm';
/** practise hint escalation (hypotheses for the beginner study) */
export const HINT_NAME_MS = 2500;
export const HINT_WHERE_MS = 8000;
const BLACK = new Set([1, 3, 6, 8, 10]);
/** "white key, 2 keys up from E♭4": where to find a note relative to the last one played */
export function whereIs(pitch: number, from: number | null, tonicPc: number): string {
  const kind = BLACK.has(pitch % 12) ? 'black key' : 'white key';
  if (from === null || from === pitch) return from === pitch ? `${kind}, the same key again` : `${kind}`;
  const d = pitch - from;
  return `${kind}, ${Math.abs(d)} key${Math.abs(d) === 1 ? '' : 's'} ${d > 0 ? 'up' : 'down'} from ${noteName(from, tonicPc)}`;
}
/** real seconds after a note's window closes before it is marked missed */
const SWEEP_GRACE_SEC = 0.3;

export interface RunnerDeps {
  timeline: Timeline;
  section: LearnSection;
  notes: TimelineNote[];
  mode: LearnMode;
  loops: LoopCount;
  tempo: number;
  metronome: boolean;
  /** Test variant: the music waits for you (no fixed tempo); rhythm judged at your own tempo */
  followMe?: boolean;
  /** key notes a test must not miss; default: the automatic choice (a lesson can set its own, C6.1) */
  critical?: Set<number>;
  player: PerformancePlayer;
  chain: PianoChain | null;
  /** how to name a note in hints (drums: the kit piece; guitar: string and fret); default the piano name */
  describe?: (pitch: number) => string;
  onUi: (ui: RunnerUi) => void;
  onFinish: (result: Omit<LearnResult, 'id' | 'songId' | 'songTitle'>) => void;
}

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT_KEYS = new Set([5, 10, 3, 8, 1]);
/**
 * Note name spelled like the sheet music (music-core `keySignatureFor`): flats in F, B♭, E♭, A♭,
 * D♭; sharps in C and the sharp keys, where F♯ major writes F as E♯.
 */
export const noteName = (p: number, tonicPc?: number) => {
  const names = tonicPc === undefined ? NAMES : FLAT_KEYS.has(tonicPc) ? FLAT_NAMES : SHARP_NAMES;
  const name = tonicPc === 6 && p % 12 === 5 ? 'E♯' : names[p % 12];
  return `${name}${Math.floor(p / 12) - 1}`;
};

export class ModeRunner {
  private state: RunState = 'idle';
  private pass = 1;
  private looper: SectionLooper | null = null;
  /** exposed read-only for dev tooling and tests */
  wait: WaitModeSession | null = null;
  private test: LiveTestSession | null = null;
  private rhythm: LiveRhythmSession | null = null;
  private offsetsMs: number[] = [];
  private lastHit: RunnerUi['lastHit'];
  private readonly critical: Set<number>;
  /** host ms when practise started waiting for the current note (hint escalation) */
  private waitStart: number | null = null;
  private lastPlayedPitch: number | null = null;
  /** follow-me: host ms each note group was completed */
  private followTimes: number[] = [];
  private get waits() {
    return this.d.mode === 'practise' || (this.d.mode === 'test' && !!this.d.followMe);
  }
  private lastNow = 0;
  /** host ms ↔ song seconds for the timed modes (Test, Rhythm) */
  readonly clock = new PracticeClock();
  /** where the timed run starts (exposed for dev tooling and tests) */
  get t0Host() {
    return this.clock.hostAt(this.t0Song);
  }
  private t0Song = 0;
  private startedAt = 0;
  private firstNote: number;
  private readonly pressed = new Map<number, boolean>();
  private readonly pulses: LivePulse[] = [];
  private clickSynth: Tone.Synth | null = null;
  private lastUi = 0;
  /** advances the session independently of rendering (hidden tabs, paused rAF) */
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastFeedback: RunnerUi['lastFeedback'];

  /** a tempo asked for while Learn plays: it takes effect at the next bar line (song seconds) */
  private pendingTempo: { tempo: number; at: number } | null = null;

  constructor(private d: RunnerDeps) {
    this.firstNote = d.section.firstNote;
    this.critical = d.critical ?? criticalNoteIds(d.timeline, d.notes);
  }

  get running() {
    return this.state === 'countIn' || this.state === 'running';
  }

  /** idle visual time: show the section's first notes approaching */
  private get idleTime() {
    return this.d.section.start;
  }

  async start(now = performance.now()) {
    this.stop();
    await Tone.start();
    this.startedAt = now;
    this.pass = 1;
    this.lastFeedback = undefined;
    this.lastHit = undefined;
    this.offsetsMs = [];
    const { mode, section, player, tempo } = this.d;
    if (mode === 'learn') {
      this.looper = new SectionLooper(section.start, section.end, this.d.loops);
      player.setRate(tempo);
      player.seek(section.start);
      await player.play();
      this.state = 'running';
    } else if (this.waits) {
      this.followTimes = [];
      this.wait = new WaitModeSession(groupOnsets(this.d.notes), section.start, section.end, mode === 'test');
      this.lastNow = now;
      this.state = 'running';
    } else {
      const beat = 60 / (this.d.timeline.meta.bpm || 120);
      if (mode === 'test') this.test = new LiveTestSession(this.d.notes, tempo);
      else this.rhythm = new LiveRhythmSession(groupOnsets(this.d.notes), tempo, beat);
      // count-in: four beats before the first note (shortened if the song starts sooner)
      this.t0Song = Math.max(this.d.timeline.meta.trimStart + 0.8, this.firstNote - 4 * beat);
      this.clock.start(this.t0Song, now + 120, tempo);
      this.scheduleClicks(beat);
      this.state = 'countIn';
    }
    // correctness must not depend on rendering (Master Doc §10.1): tick the session on a timer too
    this.timer = setInterval(() => {
      const t = performance.now();
      const st = this.advance(t);
      this.emit(t, false, st);
    }, 50);
    this.emit(now, true);
  }

  private clearTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  stop() {
    this.clearTimer();
    if (this.d.mode === 'learn') this.d.player.pause();
    this.clickSynth?.dispose();
    this.clickSynth = null;
    this.sound(() => this.d.chain?.sampler.releaseAll());
    this.pressed.clear();
    if (this.running) this.state = 'idle';
  }

  dispose() {
    this.stop();
  }

  private scheduleClicks(beat: number) {
    const synth = new Tone.Synth({ oscillator: { type: 'triangle' }, envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.02 } });
    synth.volume.value = -10;
    synth.toDestination();
    this.clickSynth = synth;
    const end = this.d.metronome ? this.d.section.lastNote : this.firstNote - 1e-3;
    for (const c of metronomeClicks(this.d.timeline.beats, this.clock, this.t0Song, end, Tone.now(), performance.now()))
      synth.triggerAttackRelease(c.accent ? 'A5' : 'E5', 0.05, c.at);
  }

  private songTimeAt(hostMs: number) {
    return this.clock.songAt(hostMs);
  }

  // ------------------------------------------------------------------ input

  press(pitch: number, hostMs: number, velocity = 100) {
    // score first: correctness must never depend on audio (samples may still be loading).
    // Bring the session up to the event's own timestamp, not to "now": if the page stalled (GC,
    // a busy main thread), a press that was on time must still be scored as on time.
    if (this.running) this.advance(hostMs);
    let ok = true;
    if (this.waits && this.wait && this.state === 'running') {
      const done = this.wait.stats.groupsDone;
      const fb = this.wait.press(pitch);
      ok = fb !== 'wrong';
      if (this.wait.stats.groupsDone > done) this.followTimes.push(hostMs);
      if (fb === 'correct') {
        this.lastPlayedPitch = pitch;
        if (this.wait.state !== 'waiting') this.waitStart = null;
      }
    } else if (this.d.mode === 'test' && this.test && this.state === 'running') {
      const r = this.test.press(pitch, this.songTimeAt(hostMs));
      ok = r.kind !== 'wrong';
      if (r.kind !== 'wrong' && r.offset !== undefined) this.hit(r.kind, (r.offset / this.d.tempo) * 1000, hostMs);
    } else if (this.d.mode === 'rhythm' && this.rhythm && this.state === 'running') {
      const r = this.rhythm.tap(this.songTimeAt(hostMs));
      if (r.kind === 'collapsed') return; // part of the same tap (a mashed chord)
      ok = r.kind !== 'extra';
      if (r.kind !== 'extra' && r.offsetMs !== undefined) this.hit(r.kind, r.offsetMs, hostMs);
    }
    this.pressed.set(pitch, ok);
    this.pulses.push({ pitch, t0: hostMs / 1000, ok });
    if (this.pulses.length > 64) this.pulses.shift();
    this.lastFeedback = { pitch, ok, at: hostMs };
    this.emit(hostMs, true);
    this.sound(() => this.d.chain?.sampler.triggerAttack(midiToFreq(pitch), Tone.now(), velocityGain(velocity)));
  }

  private hit(kind: 'correct' | 'early' | 'late', offsetMs: number, at: number) {
    this.offsetsMs.push(Math.round(offsetMs));
    this.lastHit = { kind, offsetMs, at };
  }

  /** play a sound if the piano is ready; never let audio errors break input handling */
  private sound(fn: () => void) {
    try {
      // a key press is a user gesture: unlock audio so live notes sound even before Start
      if (Tone.getContext().state !== 'running') void Tone.start();
      if (this.d.chain && !this.d.chain.sampler.loaded) return;
      fn();
    } catch {
      /* samples not loaded yet / context suspended */
    }
  }

  release(pitch: number) {
    this.pressed.delete(pitch);
    this.sound(() => this.d.chain?.sampler.triggerRelease(midiToFreq(pitch), Tone.now()));
  }

  // ------------------------------------------------------------------ per frame

  frame(now: number): { t: number; live: LiveOverlay } {
    const t = this.advance(now);
    this.emit(now, false, t);
    const hints = this.d.mode === 'practise' && this.wait ? this.wait.awaiting : [];
    return { t, live: { now: now / 1000, pressed: this.pressed, hints, pulses: this.pulses, noteStates: this.noteStates() } };
  }

  private statesCache: { sig: string; map: Map<number, NoteStateName> } | null = null;
  /** per-note judgement for the 3D notes; a new Map only when something changed */
  private noteStates(): Map<number, NoteStateName> | undefined {
    const entries: [number, NoteStateName][] = [];
    if (this.test) for (const [id, o] of this.test.outcome) entries.push([id, o]);
    else if (this.rhythm) this.rhythm.groups.forEach((g, i) => this.rhythm!.outcome[i] && g.noteIds.forEach((id) => entries.push([id, this.rhythm!.outcome[i]])));
    else if (this.wait) this.wait.groups.forEach((g, i) => {
      const r = this.wait!.groupResult[i];
      if (r !== 'pending') g.noteIds.forEach((id) => entries.push([id, r === 'clean' ? 'correct' : 'late']));
    });
    if (!entries.length) return undefined;
    const sig = entries.map(([id, s]) => `${id}${s[0]}`).join();
    if (this.statesCache?.sig !== sig) this.statesCache = { sig, map: new Map(entries) };
    return this.statesCache.map;
  }

  /** whether the tempo can change now: always when stopped; while playing in Learn and Practise
   *  (Test and Rhythm are scored at the tempo they started with) */
  canChangeTempo(): boolean {
    return this.state === 'idle' || this.state === 'finished' || this.d.mode === 'learn' || this.d.mode === 'practise';
  }

  /**
   * A new tempo. Stopped: from the next start. Learn (playing): at the next bar line, so the music
   * never lurches mid-bar. Practise: at once (the music waits for you anyway).
   */
  setTempo(tempo: number) {
    if (tempo === this.d.tempo && !this.pendingTempo) return;
    if (this.state === 'running' && this.d.mode === 'learn') {
      const t = this.d.player.time;
      const next = this.d.timeline.beats.find((b) => b.beat === 1 && b.t > t + 0.02);
      this.pendingTempo = { tempo, at: next ? next.t : t };
      return;
    }
    this.pendingTempo = null;
    this.d = { ...this.d, tempo };
  }

  private advance(now: number): number {
    const { mode, section } = this.d;
    if (mode === 'learn') {
      if (this.state !== 'running' || !this.looper) return this.state === 'finished' ? section.end : this.d.player.isPlaying ? this.d.player.time : this.idleTime;
      if (this.pendingTempo && this.d.player.time >= this.pendingTempo.at - 0.01) {
        this.d = { ...this.d, tempo: this.pendingTempo.tempo };
        this.d.player.setRate(this.pendingTempo.tempo);
        this.pendingTempo = null;
      }
      const t = this.d.player.time;
      const action = this.looper.update(t);
      if (action.kind === 'restart') {
        this.pass = action.pass;
        this.d.player.seek(action.seekTo);
      } else if (action.kind === 'done') {
        this.d.player.pause();
        this.finish(now);
      }
      return t;
    }
    if (this.waits) {
      if (!this.wait) return this.idleTime;
      if (this.state === 'running') {
        const dt = Math.max(0, now - this.lastNow);
        this.lastNow = Math.max(this.lastNow, now);
        const before = this.wait.state;
        this.wait.advance((dt / 1000) * this.d.tempo);
        if (this.wait.state === 'waiting' && before !== 'waiting') this.waitStart = now;
        if (this.wait.state === 'finished' && this.wait.time >= section.end) {
          const more = mode === 'practise' && (this.d.loops === 'infinite' || this.pass < this.d.loops);
          if (more) {
            this.pass += 1;
            this.wait = new WaitModeSession(groupOnsets(this.d.notes), section.start, section.end);
          } else {
            this.finish(now);
          }
        }
      }
      return this.wait.time;
    }
    // test / rhythm
    const session = this.test ?? this.rhythm;
    if (!session) return this.idleTime;
    if (this.state === 'idle') return this.idleTime;
    if (this.state === 'finished') return Math.min(this.songTimeAt(now), section.end);
    const st = this.songTimeAt(now);
    if (this.state === 'countIn' && st >= this.firstNote - 0.25 * this.d.tempo) this.state = 'running';
    if (this.state === 'running') {
      // a note counts as missed only a little after its window closes, so input events that were
      // delayed by a stalled page (their timestamps are still right) can still match it
      session.sweep(st - SWEEP_GRACE_SEC * this.d.tempo);
      if (session.isFinished(st - SWEEP_GRACE_SEC * this.d.tempo) && st >= section.end) this.finish(now);
    }
    return Math.max(this.t0Song, st);
  }

  private finish(now: number) {
    this.clearTimer();
    this.state = 'finished';
    this.clickSynth?.dispose();
    this.clickSynth = null;
    const base = { sectionIndex: this.d.section.index, toIndex: this.d.section.toIndex, rangeKey: this.d.section.key, mode: this.d.mode, tempo: this.d.tempo, at: Date.now(), durationSec: (now - this.startedAt) / 1000 };
    if (this.d.mode === 'test' && this.d.followMe && this.wait) {
      const s = this.wait.stats;
      const ft = followMeTiming(this.wait.groups.map((g) => g.time), this.followTimes);
      this.d.onFinish({
        ...base,
        variant: 'followMe',
        total: s.groupsTotal,
        groupsTotal: s.groupsTotal,
        cleanGroups: s.cleanGroups,
        wrongPresses: s.wrongPresses,
        // right first try, with wrong presses costing like in Test
        accuracy: s.groupsTotal + s.wrongPresses ? s.cleanGroups / (s.groupsTotal + s.wrongPresses) : 0,
        timing: ft.timing,
        tempoRatio: +ft.tempoRatio.toFixed(3),
      });
    } else if (this.d.mode === 'test' && this.test) {
      this.test.sweep(Infinity);
      const c = this.test.counts;
      const missedIds = [...this.test.outcome].filter(([, o]) => o === 'missed').map(([id]) => id);
      this.d.onFinish({
        ...base,
        total: c.total,
        correct: c.correct,
        early: c.early,
        late: c.late,
        missed: c.missed,
        wrong: c.wrong,
        accuracy: this.test.accuracy,
        timing: this.test.timing,
        missedIds,
        criticalMissed: missedIds.filter((id) => this.critical.has(id)).length,
        offsetsMs: this.offsetsMs,
      });
    } else if (this.d.mode === 'rhythm' && this.rhythm) {
      this.rhythm.sweep(Infinity);
      const c = this.rhythm.counts;
      this.d.onFinish({ ...base, total: c.total, correct: c.correct, early: c.early, late: c.late, missed: c.missed, extra: c.extra, accuracy: this.rhythm.accuracy, timing: this.rhythm.timing, offsetsMs: this.offsetsMs });
    } else if (this.d.mode === 'practise' && this.wait) {
      const s = this.wait.stats;
      this.d.onFinish({ ...base, groupsTotal: s.groupsTotal, cleanGroups: s.cleanGroups, wrongPresses: s.wrongPresses, loops: this.pass });
    } else {
      this.d.onFinish({ ...base, loops: this.pass });
    }
    this.emit(now, true);
  }

  // ------------------------------------------------------------------ ui

  private emit(now: number, force: boolean, time?: number) {
    if (!force && now - this.lastUi < 90) return;
    this.lastUi = now;
    const { mode } = this.d;
    const t = time ?? (mode === 'practise' ? this.wait?.time : timedMode(mode) ? this.songTimeAt(now) : this.d.player.time) ?? this.idleTime;
    const ui: RunnerUi = {
      state: this.state,
      mode,
      pass: this.pass,
      passes: timedMode(mode) ? 1 : this.d.loops === 'infinite' ? null : this.d.loops,
      callout: '',
      time: t,
      awaiting: [],
      lastFeedback: this.lastFeedback,
      lastHit: this.lastHit,
    };
    if (this.d.followMe && mode === 'test' && this.wait) {
      // blind: no awaited keys, no hints; the sheet shows how each note went
      ui.practise = { ...this.wait.stats };
      ui.groupResult = [...this.wait.groupResult];
      const outcomes = new Map<number, NoteOutcome>();
      this.wait.groups.forEach((g, i) => {
        const r = this.wait!.groupResult[i];
        if (r !== 'pending') g.noteIds.forEach((id) => outcomes.set(id, r === 'clean' ? 'correct' : 'late'));
      });
      ui.outcomes = outcomes;
      ui.wrongPresses = [];
      ui.followMe = true;
    }
    if (mode === 'practise' && this.wait) {
      ui.awaiting = this.wait.awaiting;
      ui.practise = { ...this.wait.stats };
      ui.groupResult = [...this.wait.groupResult];
      // hint escalation: first only the glowing key, then the note name, then where to find it
      if (this.state === 'running' && ui.awaiting.length && this.waitStart !== null) {
        const waited = now - this.waitStart;
        ui.hintLevel = waited >= HINT_WHERE_MS ? 2 : waited >= HINT_NAME_MS ? 1 : 0;
        const tonic = this.d.timeline.meta.keyTonicPc ?? 0;
        const describe = this.d.describe;
        if (ui.hintLevel >= 1) ui.callout = `Play ${ui.awaiting.map((p) => (describe ? describe(p) : noteName(p, tonic))).join(' + ')}`;
        if (ui.hintLevel >= 2 && !describe) ui.callout += ` · ${whereIs(ui.awaiting[0], this.lastPlayedPitch, tonic)}`;
      }
    }
    if (mode === 'test' && this.test) {
      ui.test = this.test.counts;
      ui.accuracy = this.test.accuracy;
      ui.timing = this.test.timing;
      ui.outcomes = new Map(this.test.outcome);
      ui.wrongPresses = [...this.test.wrongPresses];
    }
    if (mode === 'rhythm' && this.rhythm) {
      const r = this.rhythm;
      ui.rhythm = r.counts;
      ui.accuracy = r.accuracy;
      ui.timing = r.timing;
      ui.meanOffsetMs = r.meanOffsetMs;
      const outcomes = new Map<number, NoteOutcome>();
      r.groups.forEach((g, i) => r.outcome[i] && g.noteIds.forEach((id) => outcomes.set(id, r.outcome[i])));
      ui.outcomes = outcomes;
      ui.wrongPresses = [];
    }
    if (timedMode(mode) && (this.test || this.rhythm) && !this.d.followMe) {
      if (this.state === 'countIn') {
        const beat = 60 / (this.d.timeline.meta.bpm || 120);
        const left = Math.ceil((this.firstNote - this.songTimeAt(now)) / beat);
        ui.callout = left > 0 ? String(left) : 'Go';
      }
    }
    if (this.state === 'finished') ui.callout = mode === 'learn' ? 'Done' : 'Section complete';
    this.d.onUi(ui);
  }
}
