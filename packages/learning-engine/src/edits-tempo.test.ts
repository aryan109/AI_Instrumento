import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Timeline } from '@keysutra/timeline-schema';
import { BeatClock } from '@keysutra/music-core';
import { buildSections, splitSectionEdit, mergeSectionEdit, moveBoundaryEdit, NO_EDITS, type SectionEdits } from './sections';
import { simplifyTempo, hasTempoChanges, medianBpm } from './tempo';

const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8')) as Timeline;

/** the same song with a strong ritardando: time stretches more and more toward the end */
function warped(t: Timeline): Timeline {
  const w = (x: number) => x + 0.004 * (x - 15) ** 2;
  return {
    ...t,
    meta: { ...t.meta, trimStart: w(t.meta.trimStart), trimEnd: w(t.meta.trimEnd), firstNote: w(t.meta.firstNote), lastNote: w(t.meta.lastNote), durationSec: w(t.meta.durationSec) },
    notes: t.notes.map((n) => ({ ...n, start: w(n.start), end: w(n.end), keyUp: w(n.keyUp) })),
    beats: t.beats.map((b) => ({ ...b, t: w(b.t) })),
    phrases: t.phrases.map((p) => ({ ...p, start: w(p.start), end: w(p.end) })),
  };
}

describe('simplified fixed tempo (L2.4)', () => {
  it('detects tempo changes', () => {
    expect(hasTempoChanges(tl)).toBe(false);
    expect(hasTempoChanges(warped(tl))).toBe(true);
  });

  it('makes every beat equal and keeps every note at the same place in the bar', () => {
    const src = warped(tl);
    const simple = simplifyTempo(src);
    expect(hasTempoChanges(simple)).toBe(false);
    const gaps = simple.beats.slice(1).map((b, i) => b.t - simple.beats[i].t);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-5);
    expect(simple.meta.bpm).toBeCloseTo(medianBpm(src), 6);
    const a = new BeatClock(src.beats, src.meta.bpm);
    const b = new BeatClock(simple.beats, simple.meta.bpm);
    for (const [i, n] of src.notes.entries()) expect(b.toBeats(simple.notes[i].start)).toBeCloseTo(a.toBeats(n.start), 4);
    // pitches, ids, order unchanged; the original is not modified
    expect(simple.notes.map((n) => [n.id, n.pitch])).toEqual(src.notes.map((n) => [n.id, n.pitch]));
    expect(src.notes[0].start).toBe(warped(tl).notes[0].start);
  });

  it('is the identity (within rounding) on a song that is already steady', () => {
    const s = simplifyTempo(tl);
    tl.notes.forEach((n, i) => expect(Math.abs(s.notes[i].start - n.start)).toBeLessThan(2e-3));
  });
});

describe('section boundary edits (L1.5)', () => {
  const auto = buildSections(tl);
  const invariant = (edits: SectionEdits) => {
    const secs = buildSections(tl, { edits });
    const ids = secs.flatMap((s) => s.noteIds);
    expect(new Set(ids).size).toBe(tl.notes.length);
    expect(ids.length).toBe(tl.notes.length);
    expect(secs.every((s) => s.noteCount > 0)).toBe(true);
    // time order: each section starts after the previous one ends its first onset
    secs.slice(1).forEach((s, i) => expect(s.firstNote).toBeGreaterThan(secs[i].firstNote));
    return secs;
  };

  it('split adds one section, merge removes one, both survive as overrides', () => {
    const split = splitSectionEdit(tl, auto, 0, NO_EDITS);
    const a = invariant(split);
    expect(a.length).toBe(auto.length + 1);
    expect(a[0].noteCount + a[1].noteCount).toBe(auto[0].noteCount);
    const merged = mergeSectionEdit(a, 0, split);
    expect(invariant(merged).length).toBe(auto.length);
    const m2 = mergeSectionEdit(auto, 2, NO_EDITS);
    const b = invariant(m2);
    expect(b.length).toBe(auto.length - 1);
    expect(b[2].noteCount).toBe(auto[2].noteCount + auto[3].noteCount);
  });

  it('moving a boundary shifts one onset between neighbours', () => {
    const later = invariant(moveBoundaryEdit(tl, auto, 1, 1, NO_EDITS));
    expect(later[0].noteCount).toBe(auto[0].noteCount + 1);
    expect(later[1].noteCount).toBe(auto[1].noteCount - 1);
    const earlier = invariant(moveBoundaryEdit(tl, auto, 1, -1, NO_EDITS));
    expect(earlier[0].noteCount).toBe(auto[0].noteCount - 1);
    // the first section has no start to move
    expect(moveBoundaryEdit(tl, auto, 0, -1, NO_EDITS)).toBe(NO_EDITS);
  });

  it('property: any sequence of edits keeps every note in exactly one non-empty section', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.constantFrom('split', 'merge', 'left', 'right'), fc.nat(40)), { maxLength: 25 }), (ops) => {
        let edits = NO_EDITS;
        for (const [op, k] of ops) {
          const secs = buildSections(tl, { edits });
          const i = k % secs.length;
          edits =
            op === 'split' ? splitSectionEdit(tl, secs, i, edits) : op === 'merge' ? mergeSectionEdit(secs, i, edits) : moveBoundaryEdit(tl, secs, i, op === 'left' ? -1 : 1, edits);
          invariant(edits);
        }
      }),
      { numRuns: 60 },
    );
  });
});
