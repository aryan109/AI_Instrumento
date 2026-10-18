import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { notate, splitDuration, keySignatureFor, spellPitch, BeatClock, type BeatMark } from './notation';

// 4/4 at 120 BPM: a beat every 0.5 s, bar 1 starting at t = 0
const grid = (bars: number, spb = 0.5): BeatMark[] =>
  Array.from({ length: bars * 4 + 1 }, (_, i) => ({ t: i * spb, bar: 1 + Math.floor(i / 4), beat: 1 + (i % 4) }));

const fmt = (m: ReturnType<typeof notate>) =>
  m.map((x) => x.events.map((e) => `${e.kind === 'rest' ? 'r' : ''}${e.value}${e.dots ? '.' : ''}${e.tieToNext ? '~' : ''}`).join(' '));

describe('rhythm notation quantizer', () => {
  it('reads four quarters, then a half and two eighths with a rest', () => {
    const beats = grid(2);
    const notes = [
      { id: 0, pitch: 60, start: 0, end: 0.48 },
      { id: 1, pitch: 62, start: 0.5, end: 0.98 },
      { id: 2, pitch: 64, start: 1.0, end: 1.45 },
      { id: 3, pitch: 65, start: 1.5, end: 1.97 },
      { id: 4, pitch: 67, start: 2.0, end: 2.95 },
      { id: 5, pitch: 65, start: 3.0, end: 3.22 },
      { id: 6, pitch: 64, start: 3.25, end: 3.49 },
    ];
    expect(fmt(notate(notes, beats))).toEqual(['q q q q', 'h 8 8 rq']);
  });

  it('snaps human timing to the 16th grid', () => {
    const beats = grid(1);
    // slightly early/late eighths
    const notes = [0.02, 0.24, 0.51, 0.77].map((t, i) => ({ id: i, pitch: 60 + i, start: t, end: t + 0.2 }));
    const m = notate(notes, beats);
    expect(m[0].events.filter((e) => e.kind === 'note').map((e) => e.start)).toEqual([0, 2, 4, 6]);
    expect(fmt(m)[0]).toBe('8 8 8 8 rh');
  });

  it('writes detached playing as full values, but keeps real rests', () => {
    const beats = grid(1);
    // staccato eighths (released after a 16th) → plain eighths; then a quarter released after an
    // eighth, a full beat before the next note → quarter-length gap stays a rest
    const notes = [
      { id: 0, pitch: 60, start: 0, end: 0.12 },
      { id: 1, pitch: 62, start: 0.25, end: 0.37 },
      { id: 2, pitch: 64, start: 0.5, end: 0.74 },
      { id: 3, pitch: 65, start: 1.5, end: 1.98 },
    ];
    expect(fmt(notate(notes, beats))).toEqual(['8 8 8 r8 rq q']);
    expect(fmt(notate(notes, beats, { legato: false }))).toEqual(['16 r16 16 r16 8 r8 rq q']);
  });

  it('ties a note across the barline', () => {
    const beats = grid(2);
    const notes = [{ id: 0, pitch: 60, start: 1.5, end: 2.5 }]; // beat 4 of bar 1 → beat 2 of bar 2
    const m = notate(notes, beats);
    expect(fmt(m)).toEqual(['rh rq q~', 'q rq rh']);
    expect(m[0].bar).toBe(1);
    expect(m[1].bar).toBe(2);
    const pieces = m.flatMap((x) => x.events).filter((e) => e.kind === 'note');
    expect(pieces.map((p) => p.onset)).toEqual([true, false]);
  });

  it('groups same-onset notes into one chord', () => {
    const m = notate(
      [
        { id: 0, pitch: 64, start: 0, end: 1.98 },
        { id: 1, pitch: 60, start: 0.01, end: 1.97 },
      ],
      grid(1),
    );
    expect(m[0].events[0]).toMatchObject({ kind: 'note', pitches: [60, 64], noteIds: [0, 1], value: 'w' });
  });

  it('never lets a dotted value hide a beat; long values start on beats', () => {
    // dotted eighth starting on the "and" would cross beat 2: written 8 + 16 tied
    expect(splitDuration(2, 3)).toEqual([
      { len: 2, value: '8', dots: 0 },
      { len: 1, value: '16', dots: 0 },
    ]);
    expect(splitDuration(0, 6)).toEqual([{ len: 6, value: 'q', dots: 1 }]);
    expect(splitDuration(2, 6).map((x) => x.len)).toEqual([2, 4]);
  });

  it('measure numbers follow the beat grid, even when the song starts mid-bar', () => {
    const fix = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8'));
    const notes = fix.notes.slice(0, 12);
    const m = notate(notes, fix.beats, { timeSig: fix.meta.timeSig, bpm: fix.meta.bpm });
    const clock = new BeatClock(fix.beats, fix.meta.bpm);
    const firstBeat = fix.beats[Math.floor(clock.toBeats(notes[0].start) + 1e-6)];
    expect(m[0].bar).toBe(firstBeat.bar);
    for (const x of m) expect(x.events.reduce((a, e) => a + e.dur, 0)).toBe(x.length);
    // every note id is written exactly once as an onset
    const onsets = m.flatMap((x) => x.events).filter((e) => e.onset).flatMap((e) => e.noteIds);
    expect(onsets.sort((a, b) => a - b)).toEqual(notes.map((n: { id: number }) => n.id));
  });

  it('property: measures are always full, events ordered, every note has one onset', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 400 }), fc.integer({ min: 1, max: 40 }), fc.integer({ min: 48, max: 84 })), { minLength: 1, maxLength: 60 }),
        (raw) => {
          const notes = raw.map(([s, d, p], i) => ({ id: i, pitch: p, start: s * 0.05, end: s * 0.05 + d * 0.05 }));
          const m = notate(notes, grid(30));
          for (const x of m) {
            expect(x.events.reduce((a, e) => a + e.dur, 0)).toBe(x.length);
            let p = 0;
            for (const e of x.events) {
              expect(e.start).toBe(p);
              p += e.dur;
            }
          }
          const ids = m.flatMap((x) => x.events).filter((e) => e.onset).flatMap((e) => e.noteIds);
          expect(new Set(ids).size).toBe(notes.length);
        },
      ),
    );
  });

  it('key signatures and spelling', () => {
    expect(keySignatureFor(1)).toEqual({ name: 'Db', fifths: -5 }); // C# major is written as D♭ (5 flats, not 7 sharps)
    expect(keySignatureFor(7).name).toBe('G');
    expect(spellPitch(61, -5)).toBe('db/4');
    expect(spellPitch(61, 2)).toBe('c#/4');
    expect(spellPitch(65, 6)).toBe('e#/4');
    expect(spellPitch(71, -6)).toBe('cb/5');
  });
});
