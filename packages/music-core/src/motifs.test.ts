import { describe, expect, it } from 'vitest';
import { findMotifs, melodyTokens, repeatsOf, tokenSimilarity } from './motifs';

const beat = 0.5;
const line = (pitches: number[], t0 = 0, step = 0.5) => pitches.map((p, i) => ({ start: t0 + i * step, pitch: p }));

describe('motifs', () => {
  it('tokens are intervals and gaps, from the top voice', () => {
    const chordy = [...line([60, 62, 64]), { start: 0, pitch: 48 }];
    expect(melodyTokens(chordy, beat)).toEqual([[2, 4], [2, 4]]);
  });
  it('a section that repeats an earlier one — even a step higher — is found; a different one is not', () => {
    const a = line([60, 62, 64, 65, 67, 65, 64, 62]);
    const b = line([62, 64, 66, 67, 69, 67, 66, 64], 10); // the same, a tone higher
    const c = line([60, 59, 57, 55, 57, 59, 60, 62], 20);
    const d = line([60, 62, 64, 65, 67, 65, 64, 60], 30); // one note changed (7 of 7 intervals → 6 same)
    const r = repeatsOf([a, b, c, d], beat);
    expect(r[0]).toBeNull();
    expect(r[1]).toBe(0);
    expect(r[2]).toBeNull();
    expect(tokenSimilarity(melodyTokens(a, beat), melodyTokens(d, beat))).toBeLessThan(0.9);
    expect(r[3]).toBeNull();
  });
  it('finds a repeated figure and its occurrences', () => {
    const fig = [60, 64, 67, 72, 67];
    const notes = line([...fig, 50, 52, ...fig.map((p) => p + 2), 41, 44, ...fig]);
    const m = findMotifs(notes, beat);
    expect(m[0].notes).toBeGreaterThanOrEqual(5);
    expect(m[0].starts).toEqual([0, 7, 14]);
    expect(m[0].transposed).toBe(true);
  });
});
