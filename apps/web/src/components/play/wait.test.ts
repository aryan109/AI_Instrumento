import { describe, it, expect } from 'vitest';
import type { TimelineNote } from '@keysutra/timeline-schema';
import { accuracy, isDone, mustWait, press, START, waitSteps, wanted } from './wait';

const note = (id: number, pitch: number, start: number): TimelineNote => ({ id, pitch, start, end: start + 0.3, keyUp: start + 0.3, velocity: 90, hand: 'R', part: 'p', phraseId: 0 });

describe('practise on a video: wait for the right keys', () => {
  const notes = [note(0, 60, 10), note(1, 64, 10.01), note(2, 62, 10.5), note(3, 67, 11)];
  const steps = waitSteps(notes, 8);

  it('groups a chord into one step, in video seconds', () => {
    expect(steps).toEqual([
      { t: 2, pitches: [60, 64] },
      { t: 2.5, pitches: [62] },
      { t: 3, pitches: [67] },
    ]);
  });

  it('the video waits at a step until all its keys are pressed, then moves on', () => {
    let s = START;
    expect(mustWait(steps, s, 1.9)).toBe(false);
    expect(mustWait(steps, s, 2.0)).toBe(true);
    expect(wanted(steps, s)).toEqual([60, 64]);
    s = press(steps, s, 64).state;
    expect(s.step).toBe(0);
    expect(wanted(steps, s)).toEqual([60]);
    expect(press(steps, s, 64).result).toBe('repeat');
    s = press(steps, s, 60).state;
    expect(s.step).toBe(1);
    expect(mustWait(steps, s, 2.1)).toBe(false);
  });

  it('a wrong key counts against accuracy and does not move on; early presses count', () => {
    let s = { ...START, step: 1 };
    const r = press(steps, s, 61);
    expect(r.result).toBe('wrong');
    s = r.state;
    expect(s.step).toBe(1);
    s = press(steps, s, 62).state; // before the video reaches 2.5 s
    s = press(steps, s, 67).state;
    expect(isDone(steps, s)).toBe(true);
    expect(mustWait(steps, s, 99)).toBe(false);
    expect(accuracy(s)).toBeCloseTo(2 / 3);
    expect(press(steps, s, 60).result).toBe('done');
  });
});
