import { describe, it, expect } from 'vitest';
import {
  accept,
  applyReview,
  decisionCount,
  edit,
  emptyReview,
  mergeSectionWithNext,
  parseChordName,
  reject,
  relabelSection,
  revert,
  sectionStartTimes,
  splitSectionAt,
  chordName,
  keyName,
  type SongAnalysis,
} from './analysis-review';

const analysis = (over: Partial<SongAnalysis> = {}): SongAnalysis => ({
  version: 'analysis-1',
  sourceHash: 'abc',
  key: { best: { tonicPc: 1, mode: 'major', name: 'Db major', r: 0.9 }, candidates: [], confidence: 0.6 },
  meter: { numerator: 4, denominator: 4, fromFile: true, confidence: 0.95 },
  bpm: 100,
  bars: [1, 2, 3, 4].map((bar) => ({ bar, start: (bar - 1) * 2.4, end: bar * 2.4 })),
  chords: [1, 2, 3, 4].map((bar) => ({ bar, start: (bar - 1) * 2.4, end: bar * 2.4, chord: { root: 1, quality: 'maj', name: 'C#', score: 0.9 }, confidence: 0.7, candidates: [] })),
  sections: [
    { label: 'A', startBar: 1, endBar: 2, start: 0, end: 4.8, confidence: 0.6 },
    { label: 'B', startBar: 3, endBar: 4, start: 4.8, end: 9.6, confidence: 0.5 },
  ],
  mood: [{ tag: 'bright', confidence: 0.4, evidence: 'major key' }],
  raga: { candidate: true, note: 'scale only', confidence: 0.4, influences: [{ raga: 'Bilawal', sa: 'C#', saPc: 1, scaleMatch: 1, score: 1 }, { raga: 'Yaman', sa: 'F#', saPc: 6, scaleMatch: 1, score: 0.9 }] },
  ...over,
});

describe('analysis review (P5.3)', () => {
  it('without decisions everything comes from the analysis, with its confidence', () => {
    const r = applyReview(analysis());
    expect(r.key).toMatchObject({ value: { tonicPc: 1, mode: 'major' }, source: 'analysis', status: 'pending', confidence: 0.6 });
    expect(r.chords[0]).toMatchObject({ bar: 1, value: { root: 1, quality: 'maj' }, confidence: 0.7 });
    expect(r.sections.value).toEqual([
      { label: 'A', startBar: 1, endBar: 2 },
      { label: 'B', startBar: 3, endBar: 4 },
    ]);
    expect(r.raga.influences).toHaveLength(2);
  });

  it('accept, edit, reject and revert', () => {
    const a = analysis();
    let rev = emptyReview('s1', a);
    rev = edit(rev, { kind: 'chord', bar: 2 }, { root: 10, quality: 'min' }, 1);
    rev = reject(rev, { kind: 'mood', tag: 'bright' }, 2);
    rev = accept(rev, { kind: 'key' }, { tonicPc: 1, mode: 'major' }, 3);
    let r = applyReview(a, rev);
    expect(r.chords[1]).toMatchObject({ value: { root: 10, quality: 'min' }, source: 'user', status: 'edited', analysis: { root: 1, quality: 'maj' } });
    expect(r.mood[0]).toMatchObject({ value: null, status: 'rejected' });
    expect(r.key).toMatchObject({ status: 'accepted', confidence: 1 });
    expect(decisionCount(rev)).toBe(3);
    rev = revert(rev, { kind: 'chord', bar: 2 }, 4);
    r = applyReview(a, rev);
    expect(r.chords[1]).toMatchObject({ value: { root: 1, quality: 'maj' }, source: 'analysis', status: 'pending' });
    expect(decisionCount(rev)).toBe(2);
  });

  it('a re-analysis never overwrites corrections, and flags accepted values it now disagrees with', () => {
    const v1 = analysis();
    let rev = emptyReview('s1', v1);
    rev = edit(rev, { kind: 'sections' }, [{ label: 'Verse', startBar: 1, endBar: 4 }]);
    rev = accept(rev, { kind: 'key' }, { tonicPc: 1, mode: 'major' });
    const v2 = analysis({ version: 'analysis-2', key: { best: { tonicPc: 10, mode: 'minor', name: 'Bb minor', r: 0.8 }, candidates: [], confidence: 0.3 } });
    const r = applyReview(v2, rev);
    expect(r.sections.value).toEqual([{ label: 'Verse', startBar: 1, endBar: 4 }]);
    expect(r.key.value).toEqual({ tonicPc: 1, mode: 'major' });
    expect(r.key.analysis).toEqual({ tonicPc: 10, mode: 'minor' });
    expect(r.key.changedSinceReview).toBe(true);
  });

  it('section editing helpers', () => {
    const s = [
      { label: 'A', startBar: 1, endBar: 8 },
      { label: 'B', startBar: 9, endBar: 16 },
    ];
    const split = splitSectionAt(s, 5);
    expect(split).toEqual([
      { label: 'A', startBar: 1, endBar: 4 },
      { label: 'C', startBar: 5, endBar: 8 },
      { label: 'B', startBar: 9, endBar: 16 },
    ]);
    expect(splitSectionAt(s, 1)).toBe(s); // not inside a section
    expect(mergeSectionWithNext(split, 0)).toEqual(s.map((x, i) => (i === 0 ? { ...x, endBar: 8 } : x)));
    expect(relabelSection(s, 1, ' Chorus ')[1].label).toBe('Chorus');
    expect(sectionStartTimes(analysis(), [{ label: 'A', startBar: 1, endBar: 2 }, { label: 'B', startBar: 3, endBar: 4 }])).toEqual([0, 4.8]);
  });

  it('names', () => {
    expect(parseChordName('Bbm')).toEqual({ root: 10, quality: 'min' });
    expect(parseChordName('f#')).toEqual({ root: 6, quality: 'maj' });
    expect(parseChordName('Bdim')).toEqual({ root: 11, quality: 'dim' });
    expect(parseChordName('H7')).toBeNull();
    expect(chordName({ root: 1, quality: 'min' })).toBe('C#m');
    expect(keyName({ tonicPc: 1, mode: 'major' })).toBe('Db major');
    expect(keyName({ tonicPc: 8, mode: 'minor' })).toBe('G# minor');
  });
});
