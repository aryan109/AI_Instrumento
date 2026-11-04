import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import type { TimelineNote } from '@keysutra/timeline-schema';
import { pianoFingering } from '@keysutra/music-core';

let id = 0;
const line = (pitches: number[], hand: 'L' | 'R' = 'R', step = 0.3): TimelineNote[] =>
  pitches.map((pitch, i) => ({ id: id++, pitch, start: i * step, end: i * step + step * 0.9, keyUp: i * step + step * 0.9, velocity: 90, hand, part: 'p', phraseId: 0 }));
const fingers = (notes: TimelineNote[]) => {
  const f = pianoFingering(notes);
  return notes.map((n) => f.get(n.id));
};
const C_UP = [60, 62, 64, 65, 67, 69, 71, 72];

describe('piano fingering', () => {
  it('right hand C major scale: 1 2 3 1 2 3 4 5, and down 5 4 3 2 1 3 2 1', () => {
    expect(fingers(line(C_UP))).toEqual([1, 2, 3, 1, 2, 3, 4, 5]);
    expect(fingers(line([...C_UP].reverse()))).toEqual([5, 4, 3, 2, 1, 3, 2, 1]);
  });

  it('left hand C major scale: 5 4 3 2 1 3 2 1 going up', () => {
    expect(fingers(line(C_UP.map((p) => p - 12), 'L'))).toEqual([5, 4, 3, 2, 1, 3, 2, 1]);
  });

  it('five notes in one place use five fingers', () => {
    expect(fingers(line([60, 62, 64, 65, 67, 65, 64, 62, 60]))).toEqual([1, 2, 3, 4, 5, 4, 3, 2, 1]);
  });

  it('C major arpeggio 1 2 3 5, and a chord low to high', () => {
    expect(fingers(line([60, 64, 67, 72]))).toEqual([1, 2, 3, 5]);
    const chord = [60, 64, 67].map((pitch) => ({ ...line([pitch])[0], start: 0 }));
    expect(fingers(chord)).toEqual([1, 3, 5]);
    const left = [48, 52, 55].map((pitch) => ({ ...line([pitch], 'L')[0], start: 0 }));
    expect(fingers(left)).toEqual([5, 3, 1]);
  });

  it('keeps one finger on a repeated key', () => {
    const f = fingers(line([60, 60, 60, 67, 64, 65]));
    expect(f[0]).toBe(f[1]);
    expect(f[1]).toBe(f[2]);
  });

  it('gives every note of the built-in songs a finger, with no impossible moves', () => {
    const dir = 'hub/renders';
    if (!existsSync(dir)) return;
    for (const song of readdirSync(dir)) {
      const tl = JSON.parse(readFileSync(`${dir}/${song}/timeline.json`, 'utf8')) as { notes: TimelineNote[] };
      const f = pianoFingering(tl.notes);
      for (const n of tl.notes) expect(f.get(n.id), `${song} note ${n.id}`).toBeGreaterThanOrEqual(1);
      // same hand, back to back, within a second: never one finger sliding to another key, never two
      // non-thumb fingers crossing
      for (const hand of ['L', 'R']) {
        const ns = tl.notes.filter((n) => (n.hand === 'L') === (hand === 'L')).sort((a, b) => a.start - b.start);
        for (let i = 1; i < ns.length; i++) {
          const a = ns[i - 1];
          const b = ns[i];
          if (b.start - a.start < 0.03 || b.start - a.end > 0.6 || Math.abs(b.pitch - a.pitch) > 12) continue;
          const fa = f.get(a.id)!;
          const fb = f.get(b.id)!;
          if (a.pitch !== b.pitch) expect(fa, `${song} ${a.id}->${b.id}`).not.toBe(fb);
          const up = hand === 'R' ? b.pitch > a.pitch : b.pitch < a.pitch;
          if (fa !== 1 && fb !== 1 && a.pitch !== b.pitch) expect(up ? fb > fa : fb < fa, `${song} cross ${a.id}->${b.id} ${fa}->${fb}`).toBe(true);
        }
      }
    }
  });
});
