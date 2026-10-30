/**
 * Practise on a pre-rendered video (the Play page): the video pauses at each note (a chord is one
 * step) until the learner presses those keys, then plays on. All in video seconds; no rendering on
 * the device, so it runs on small phones.
 */
import type { TimelineNote } from '@keysutra/timeline-schema';

export interface WaitStep {
  /** video seconds (song seconds minus the video's start) */
  t: number;
  pitches: number[];
}

/** notes that start within this of each other are one step (a chord, or a slightly rolled one) */
const CHORD_SEC = 0.03;

export function waitSteps(notes: TimelineNote[], videoStart: number): WaitStep[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const out: WaitStep[] = [];
  for (const n of sorted) {
    const t = n.start - videoStart;
    const last = out[out.length - 1];
    if (last && t - last.t < CHORD_SEC) {
      if (!last.pitches.includes(n.pitch)) last.pitches.push(n.pitch);
    } else out.push({ t, pitches: [n.pitch] });
  }
  return out;
}

export interface WaitState {
  /** index of the step being waited for (== steps.length when the section is done) */
  step: number;
  /** keys of the current step already pressed */
  got: number[];
  /** correct key presses */
  hits: number;
  /** presses of a key that is not in the current step */
  wrong: number;
}

export const START: WaitState = { step: 0, got: [], hits: 0, wrong: 0 };

export function isDone(steps: WaitStep[], s: WaitState) {
  return s.step >= steps.length;
}

/** the video must stop here: the current step's time has come and its keys are not all pressed */
export function mustWait(steps: WaitStep[], s: WaitState, videoT: number): boolean {
  return !isDone(steps, s) && videoT >= steps[s.step].t - 0.005;
}

/**
 * A key press. Pressing a step's key early (before the video reaches it) counts too, so a learner
 * who knows the tune is never held up.
 */
export function press(steps: WaitStep[], s: WaitState, pitch: number): { state: WaitState; result: 'hit' | 'wrong' | 'repeat' | 'done' } {
  if (isDone(steps, s)) return { state: s, result: 'done' };
  const want = steps[s.step].pitches;
  if (!want.includes(pitch)) return { state: { ...s, wrong: s.wrong + 1 }, result: 'wrong' };
  if (s.got.includes(pitch)) return { state: s, result: 'repeat' };
  const got = [...s.got, pitch];
  if (got.length < want.length) return { state: { ...s, got, hits: s.hits + 1 }, result: 'hit' };
  return { state: { step: s.step + 1, got: [], hits: s.hits + 1, wrong: s.wrong }, result: 'hit' };
}

/** share of presses that were right (1 with no presses) */
export function accuracy(s: WaitState): number {
  const all = s.hits + s.wrong;
  return all ? s.hits / all : 1;
}

/** the keys to light up: the current step's keys not yet pressed */
export function wanted(steps: WaitStep[], s: WaitState): number[] {
  if (isDone(steps, s)) return [];
  return steps[s.step].pitches.filter((p) => !s.got.includes(p));
}
