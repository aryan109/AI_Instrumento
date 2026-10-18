import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import { buildSections, sectionNotes } from './sections';
import { LiveTestSession, SectionLooper, WaitModeSession, groupOnsets } from './modes';

const timeline: Timeline = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8'),
);

let nextId = 0;
const n = (pitch: number, start: number, dur = 0.3): TimelineNote => ({
  id: nextId++,
  pitch,
  start,
  end: start + dur,
  keyUp: start + dur,
  velocity: 90,
  hand: 'R',
  part: 'lead',
  phraseId: 0,
});

describe('sections', () => {
  const sections = buildSections(timeline);

  it('covers every note exactly once and is never empty', () => {
    const ids = sections.flatMap((s) => s.noteIds);
    expect(new Set(ids).size).toBe(timeline.notes.length);
    expect(ids.length).toBe(timeline.notes.length);
    expect(sections.every((s) => s.noteCount > 0)).toBe(true);
  });

  it('keeps sections practice-sized (Jan Gan Man: 131 notes)', () => {
    for (const s of sections) {
      expect(s.noteCount).toBeGreaterThanOrEqual(6);
      expect(s.noteCount).toBeLessThanOrEqual(16);
    }
    expect(sections.length).toBeGreaterThanOrEqual(8);
  });

  it('starts with a lead-in, after the silent intro, and labels bars in order', () => {
    const first = sections[0];
    expect(first.firstNote).toBeCloseTo(19.22, 1); // not the silent bars before
    expect(first.start).toBeLessThan(first.firstNote);
    expect(first.start).toBeGreaterThanOrEqual(timeline.meta.trimStart);
    for (let i = 1; i < sections.length; i++) {
      expect(sections[i].firstNote).toBeGreaterThan(sections[i - 1].firstNote);
      expect(sections[i].startBar).toBeGreaterThanOrEqual(sections[i - 1].startBar);
    }
  });

  it('sectionNotes returns the section notes sorted', () => {
    const notes = sectionNotes(timeline, sections[1]);
    expect(notes.length).toBe(sections[1].noteCount);
    expect(notes.map((x) => x.start)).toEqual([...notes.map((x) => x.start)].sort((a, b) => a - b));
  });
});

describe('Learn: SectionLooper', () => {
  it('plays once, then stops', () => {
    const l = new SectionLooper(10, 20, 1);
    expect(l.update(15).kind).toBe('continue');
    expect(l.update(20).kind).toBe('done');
  });

  it('loops exactly N times', () => {
    const l = new SectionLooper(10, 20, 3);
    const actions = [l.update(20), l.update(20), l.update(20)];
    expect(actions.map((a) => a.kind)).toEqual(['restart', 'restart', 'done']);
    expect(actions[0]).toEqual({ kind: 'restart', seekTo: 10, pass: 2 });
    expect(l.pass).toBe(3);
  });

  it('infinite never finishes', () => {
    const l = new SectionLooper(0, 1, 'infinite');
    for (let i = 0; i < 100; i++) expect(l.update(1).kind).toBe('restart');
    expect(l.total).toBeNull();
  });
});

describe('Practise: WaitModeSession', () => {
  it('groups chords into one onset', () => {
    const g = groupOnsets([n(60, 1), n(64, 1.01), n(67, 1.02), n(62, 2)]);
    expect(g.map((x) => x.pitches)).toEqual([[60, 64, 67], [62]]);
  });

  it('stops at each note and only moves on after the right key', () => {
    const s = new WaitModeSession(groupOnsets([n(60, 1), n(62, 2)]), 0, 3);
    s.advance(0.5);
    expect(s.state).toBe('running');
    s.advance(1); // would pass the first onset
    expect(s.state).toBe('waiting');
    expect(s.time).toBe(1); // frozen exactly on the note
    s.advance(5);
    expect(s.time).toBe(1); // stays frozen however long it takes
    expect(s.awaiting).toEqual([60]);
    expect(s.press(61)).toBe('wrong');
    expect(s.state).toBe('waiting');
    expect(s.press(60)).toBe('correct');
    expect(s.state).toBe('running');
    s.advance(2);
    expect(s.awaiting).toEqual([62]);
    expect(s.press(62)).toBe('correct');
    expect(s.state).toBe('finished');
    expect(s.stats).toMatchObject({ groupsDone: 2, cleanGroups: 1, wrongPresses: 1, correctPresses: 2 });
    expect(s.groupResult).toEqual(['withErrors', 'clean']);
  });

  it('a chord needs every key; repeats do not count twice', () => {
    const s = new WaitModeSession(groupOnsets([n(60, 1), n(64, 1), n(67, 1)]), 0, 2);
    s.advance(2);
    expect(s.press(60)).toBe('correct');
    expect(s.press(60)).toBe('repeat');
    expect(s.state).toBe('waiting');
    expect(s.awaiting).toEqual([64, 67]);
    s.press(67);
    s.press(64);
    expect(s.state).toBe('finished');
  });

  it('presses while not waiting are ignored (no penalty)', () => {
    const s = new WaitModeSession(groupOnsets([n(60, 5)]), 0, 6);
    expect(s.press(60)).toBe('ignored');
    expect(s.stats.wrongPresses).toBe(0);
  });

  it('property: pressing exactly the awaited keys always completes every group cleanly', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 48, max: 84 }), fc.float({ min: 0, max: 30, noNaN: true })), { minLength: 1, maxLength: 40 }), (raw) => {
        const notes = raw.map(([p, t]) => n(p, t));
        const s = new WaitModeSession(groupOnsets(notes), 0, 31);
        for (let guard = 0; guard < 10_000 && s.state !== 'finished'; guard++) {
          s.advance(0.05);
          for (const p of s.awaiting) s.press(p);
        }
        expect(s.state).toBe('finished');
        expect(s.stats.cleanGroups).toBe(s.stats.groupsTotal);
      }),
    );
  });
});

describe('Test: LiveTestSession', () => {
  it('classifies on-time, early, late, wrong and missed', () => {
    const notes = [n(60, 1), n(62, 2), n(64, 3), n(65, 4)];
    const s = new LiveTestSession(notes, 1);
    expect(s.press(60, 1.02).kind).toBe('correct');
    expect(s.press(62, 1.85).kind).toBe('early');
    expect(s.press(64, 3.15).kind).toBe('late');
    expect(s.press(70, 3.5).kind).toBe('wrong');
    expect(s.sweep(5)).toEqual([notes[3].id]); // 65 never played
    expect(s.counts).toMatchObject({ total: 4, correct: 1, early: 1, late: 1, missed: 1, wrong: 1, pending: 0 });
    expect(s.accuracy).toBeCloseTo(3 / 5);
    expect(s.isFinished(5)).toBe(true);
  });

  it('a press cannot satisfy two notes, and repeated notes are matched to the nearest', () => {
    const notes = [n(60, 1), n(60, 1.25)];
    const s = new LiveTestSession(notes, 1);
    expect(s.press(60, 1.24)).toMatchObject({ noteId: notes[1].id });
    expect(s.press(60, 1.01)).toMatchObject({ noteId: notes[0].id });
    expect(s.press(60, 1.1).kind).toBe('wrong');
  });

  it('windows shrink in song time at slower tempo (they are real-time windows)', () => {
    const notes = [n(60, 1)];
    const halfSpeed = new LiveTestSession(notes, 0.5); // accept 0.22 s real = 0.11 s song
    expect(halfSpeed.press(60, 1.15).kind).toBe('wrong');
    const full = new LiveTestSession(notes, 1);
    expect(full.press(60, 1.15).kind).toBe('late');
  });

  it('property: playing every note on time gives 100%', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 48, max: 84 }), fc.float({ min: 0, max: 60, noNaN: true })), { minLength: 1, maxLength: 60 }), (raw) => {
        const notes = raw.map(([p, t]) => n(p, t));
        const s = new LiveTestSession(notes, 1);
        for (const x of [...notes].sort((a, b) => a.start - b.start)) s.press(x.pitch, x.start);
        s.sweep(1000);
        expect(s.counts.correct).toBe(notes.length);
        expect(s.accuracy).toBe(1);
      }),
    );
  });
});
