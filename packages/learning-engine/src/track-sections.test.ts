import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildPerformanceTimeline } from '@keysutra/music-core';
import type { Timeline } from '@keysutra/timeline-schema';
import { buildSections, trackGroups } from './sections';

const example = (name: string): Timeline =>
  buildPerformanceTimeline(new Uint8Array(readFileSync(path.resolve(__dirname, '../../../examples', name))), name, 'lead');

describe('one section per track when a file keeps one phrase per track', () => {
  it('Laxmi Mata Aarti: 13 note tracks become 13 sections, in track order, every note once', () => {
    const tl = example('laxmi mata aarti.mid');
    const secs = buildSections(tl);
    const trackOf = new Map(tl.notes.map((n) => [n.id, n.track]));
    expect(secs.map((s) => trackOf.get(s.noteIds[0]))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    for (const s of secs) expect(new Set(s.noteIds.map((id) => trackOf.get(id))).size).toBe(1);
    expect(secs.map((s) => s.noteCount)).toEqual([19, 9, 11, 24, 10, 9, 3, 10, 19, 24, 10, 8, 3]);
    expect(secs.flatMap((s) => s.noteIds).sort((a, b) => a - b)).toEqual(tl.notes.map((n) => n.id));
  });

  it('a one-track file keeps the size-based sections', () => {
    const tl = example('jan gan man_piano_lead.mid');
    expect(trackGroups(tl)).toBeNull();
    expect(buildSections(tl, { size: 'small' }).length).toBeGreaterThan(buildSections(tl, { size: 'large' }).length);
  });

  it('tracks that each run through the song (hands, instruments) are not phrases', () => {
    const tl = example('laxmi mata aarti.mid');
    const last = Math.max(...tl.notes.map((n) => n.end));
    // stretch the first note of each of three tracks to the end of the song
    const long = { ...tl, notes: tl.notes.map((n) => (n.track! <= 3 && n.id === tl.notes.find((m) => m.track === n.track)!.id ? { ...n, end: last } : n)) };
    expect(trackGroups(long)).toBeNull();
    // older timelines without the track field use the size-based sections
    expect(trackGroups({ ...tl, notes: tl.notes.map(({ track: _t, ...n }) => n) })).toBeNull();
  });

  it('a lesson or song form still decides the sections', () => {
    const tl = example('laxmi mata aarti.mid');
    expect(buildSections(tl, { form: [{ start: 0, label: 'A' }] })).toHaveLength(1);
  });
});
