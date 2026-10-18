import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { planSections, sizeOptions, SECTION_SIZES, type SectionSize } from './sections';
import { TempoMapCore } from './tempo-map';

const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8'));
const beat = 60 / tl.meta.bpm;
const items = tl.notes.map((n: any) => ({ id: n.id, start: n.start, end: n.end, phrase: n.phraseId }));
const sizes = Object.keys(SECTION_SIZES) as SectionSize[];

describe('planSections (the single sectioning algorithm)', () => {
  it('every size covers each note exactly once and never makes an empty section', () => {
    for (const size of sizes) {
      const groups = planSections(items, sizeOptions(size, beat));
      const ids = groups.flat().map((x) => x.id);
      expect(new Set(ids).size, size).toBe(items.length);
      expect(ids.length, size).toBe(items.length);
      expect(groups.every((g) => g.length > 0), size).toBe(true);
    }
  });

  it('smaller sizes give more, shorter sections', () => {
    const counts = sizes.map((s) => planSections(items, sizeOptions(s, beat)).length);
    expect(counts[0]).toBeGreaterThan(counts[1]); // small > medium
    expect(counts[1]).toBeGreaterThan(counts[2]); // medium > large
    expect(counts[2]).toBeGreaterThanOrEqual(counts[3]); // large >= whole phrases
    const small = planSections(items, sizeOptions('small', beat));
    expect(Math.max(...small.map((g) => g.length))).toBeLessThanOrEqual(SECTION_SIZES.small.maxNotes);
  });

  it('is unit-agnostic: the same notes in ticks give the same grouping as in seconds', () => {
    const tpb = 480;
    const toTicks = (s: number) => Math.round((s / beat) * tpb);
    const noPhrase = items.map(({ id, start, end }: any) => ({ id, start, end }));
    const inTicks = noPhrase.map((n: any) => ({ id: n.id, start: toTicks(n.start), end: toTicks(n.end) }));
    const a = planSections(noPhrase, sizeOptions('medium', beat)).map((g) => g.map((x) => x.id));
    const b = planSections(inTicks, sizeOptions('medium', tpb)).map((g) => g.map((x) => x.id));
    expect(b).toEqual(a);
  });

  it('derives phrases from rests when no phrase ids are given', () => {
    const notes = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15].map((t, i) => ({ id: i, start: t, end: t + 0.5 }));
    const groups = planSections(notes, { minNotes: 3, maxNotes: 10, maxSpan: 100, restGap: 2 });
    expect(groups.map((g) => g.length)).toEqual([6, 6]);
  });

  it('property: any note set is fully and exactly partitioned', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.float({ min: 0, max: 200, noNaN: true }), fc.float({ min: Math.fround(0.05), max: 3, noNaN: true })), { minLength: 1, maxLength: 120 }), fc.constantFrom(...sizes), (raw, size) => {
        const notes = raw.map(([s, d], i) => ({ id: i, start: s, end: s + d }));
        const groups = planSections(notes, sizeOptions(size, 0.6));
        expect(groups.flat().map((x) => x.id).sort((x, y) => x - y)).toEqual(notes.map((n) => n.id));
        expect(groups.every((g) => g.length > 0)).toBe(true);
      }),
    );
  });
});

describe('TempoMapCore bar numbers across a time-signature change (KI-003b)', () => {
  it('keeps counting bars after 4/4 → 3/4', () => {
    // 2 bars of 4/4 (2 × 1920 ticks), then 3/4
    const map = new TempoMapCore(480, new Map([[0, 500_000]]), [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 3840, numerator: 3, denominator: 4 },
    ]);
    expect(map.tickToBarBeat(0).bar).toBe(1);
    expect(map.tickToBarBeat(1920).bar).toBe(2);
    expect(map.tickToBarBeat(3840)).toMatchObject({ bar: 3, beat: 1 });
    expect(map.tickToBarBeat(3840 + 1440)).toMatchObject({ bar: 4, beat: 1 }); // a 3/4 bar is 1440 ticks
    expect(map.tickToBarBeat(3840 + 1440 + 960)).toMatchObject({ bar: 4, beat: 3 });
  });
});
