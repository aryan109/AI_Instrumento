import { describe, it, expect } from 'vitest';
import type { TimelineNote } from '@keysutra/timeline-schema';
import { asText, letterLine, tokenAt } from '../apps/web/src/components/play/letters';
import { EMPTY, isLearned, learnedShare, withPlace, withScore } from '../apps/web/src/components/play/progress';

let id = 0;
const n = (pitch: number, start: number, dur = 0.4, phraseId = 0): TimelineNote => ({ id: id++, pitch, start, end: start + dur, keyUp: start + dur, velocity: 90, hand: 'R', part: 'p', phraseId });

describe('the Letters view', () => {
  // 120 bpm: a beat is 0.5 s
  const notes = [
    n(60, 0), n(60, 0.5), n(60, 1.0),
    // a rest of 0.6 s (more than half a beat) before G
    n(67, 2.0), n(64, 2.5), n(65, 3.0),
    // a new phrase
    n(62, 3.5, 0.4, 1), n(62, 4.0, 0.4, 1), n(64, 4.5, 0.4, 1),
  ];

  it('writes letters without octaves, with a wider gap for rests and a new line per phrase', () => {
    expect(asText(letterLine(notes, 120))).toBe('C C C   G E F\nD D E');
  });

  it('keeps sharps, joins a chord into one token, and starts a line after a long silence', () => {
    const t = letterLine([n(61, 0), n(64, 0.01), n(67, 0.02), n(70, 3)], 120);
    expect(t.map((x) => x.text)).toEqual(['C♯+E+G', 'A♯']);
    expect(t[1].before).toBe('line');
  });

  it('finds the note sounding at a time', () => {
    const t = letterLine(notes, 120);
    expect(tokenAt(t, -1)).toBe(-1);
    expect(tokenAt(t, 0)).toBe(0);
    expect(tokenAt(t, 2.2)).toBe(3);
    expect(tokenAt(t, 99)).toBe(t.length - 1);
  });
});

describe('progress', () => {
  const sections = [
    { key: 'a', noteCount: 10 },
    { key: 'b', noteCount: 30 },
  ];

  it('counts the notes of sections practised at 80% or better', () => {
    let p = withScore(EMPTY, 'a', 0.9, 1);
    expect(learnedShare(sections, p)).toBeCloseTo(0.25);
    p = withScore(p, 'b', 0.5, 2);
    expect(learnedShare(sections, p)).toBeCloseTo(0.25);
    expect(isLearned(p, 'b')).toBe(false);
    p = withScore(p, 'b', 0.85, 3);
    expect(learnedShare(sections, p)).toBe(1);
  });

  it('keeps the best score and the place to continue', () => {
    let p = withScore(EMPTY, 'a', 0.9, 1);
    p = withScore(p, 'a', 0.4, 2);
    expect(p.sections.a.best).toBe(0.9);
    p = withPlace(p, { section: 'b', mode: 'practise', rate: 0.75, time: 12.5 }, 3);
    expect(p.place).toEqual({ section: 'b', mode: 'practise', rate: 0.75, time: 12.5 });
    expect(p.sections.a.best).toBe(0.9);
    expect(learnedShare([], p)).toBe(0);
  });
});
