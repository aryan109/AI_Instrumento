import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildPerformanceTimeline } from '@keysutra/music-core';
import { pianoHands, forHand } from './hands';
import { buildSections } from './sections';

const load = (name: string, sel: 'lead' | 'all' = 'all') =>
  buildPerformanceTimeline(readFileSync(path.resolve(__dirname, `../../../fixtures/midi/${name}.mid`)), `${name}.mid`, sel);

describe('hand selection (L3.6)', () => {
  it('two piano tracks: lead = right hand, the other = left hand', () => {
    const h = pianoHands(load('two_hands_two_tracks'))!;
    expect(h).not.toBeNull();
    expect(h.estimated).toBe(false);
    expect([h.right, h.left]).toEqual([16, 8]);
    const r = forHand(h.timeline, 'R');
    const l = forHand(h.timeline, 'L');
    expect(r.notes.every((n) => n.pitch >= 72)).toBe(true);
    expect(l.notes.every((n) => n.pitch < 60)).toBe(true);
    expect(r.notes.length + l.notes.length).toBe(h.timeline.notes.length);
    expect(l.meta.pitchMax).toBeLessThan(60);
  });

  it('one track with both hands: split at middle C, marked estimated', () => {
    const h = pianoHands(load('two_hands_one_track'))!;
    expect(h.estimated).toBe(true);
    expect(h.left).toBe(8);
    expect(h.right).toBe(16);
  });

  it('a melody-only song, or melody + guitar, offers no hand choice', () => {
    expect(pianoHands(load('jan_gan_man_lead'))).toBeNull();
    expect(pianoHands(load('jan_gan_man_full'))).toBeNull(); // the guitar is not a left hand
    expect(pianoHands(load('drums_only', 'lead'))).toBeNull();
  });

  it('sections work per hand and keep note ids', () => {
    const h = pianoHands(load('two_hands_two_tracks'))!;
    const both = buildSections(h.timeline).flatMap((s) => s.noteIds).sort((a, b) => a - b);
    const left = buildSections(forHand(h.timeline, 'L')).flatMap((s) => s.noteIds);
    expect(left.every((id) => both.includes(id))).toBe(true);
    expect(left.length).toBe(8);
  });
});
