import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseLesson, serializeLesson, type Timeline } from '@keysutra/timeline-schema';
import { checkLesson, draftLesson, lessonCritical, lessonMastery, lessonSections, stepForSection, toggleCritical, toggleStepAt } from './lesson';
import { stageFor, isPassingTest, criticalNoteIds, type AttemptLike } from './progress';
import { sectionNotes } from './sections';

const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8')) as Timeline;
const midi = readFileSync(path.resolve(__dirname, '../../../examples/jan gan man_piano_lead.mid')).toString('base64');
const draft = () => draftLesson({ id: 'l1', title: 'Jan Gan Man — first lines', source: { kind: 'midi', fileName: 'jgm.mid', hash: 'abcdef0123', base64: midi }, timeline: tl, now: 1 });

describe('lesson package (C6.1)', () => {
  it('round-trips through the file format, embedded MIDI included', () => {
    const l = draft();
    l.steps[0] = { ...l.steps[0], title: 'Opening', instructions: 'Thumb on D♭. Keep the wrist level.' };
    const back = parseLesson(serializeLesson(l));
    expect(back).toEqual(l);
    expect(Buffer.from(back.source.kind === 'midi' ? back.source.base64 : '', 'base64').subarray(0, 4).toString()).toBe('MThd');
  });

  it('rejects files that are not lessons, with a readable reason', () => {
    expect(() => parseLesson('not json')).toThrow('not a KeySutra lesson');
    expect(() => parseLesson(JSON.stringify({ ...draft(), mastery: { minAccuracy: 2, minTiming: 0.9, passesToMaster: 3, criticalMissesAllowed: 0 } }))).toThrow('mastery.minAccuracy');
    expect(() => parseLesson(JSON.stringify({ ...draft(), source: { kind: 'midi', fileName: 'x', hash: '12345678', base64: 'AAAAAAAAAA' } }))).toThrow('not a standard MIDI file');
  });

  it('steps become the practice sections, named by the teacher, every note in exactly one', () => {
    let l = draft();
    const n = l.steps.length;
    const target = lessonSections(tl, l)[1].noteIds[2];
    l = toggleStepAt(l, tl, target);
    expect(l.steps).toHaveLength(n + 1);
    l.steps[2] = { ...l.steps[2], title: 'Jaya he' };
    const secs = lessonSections(tl, l);
    expect(secs).toHaveLength(n + 1);
    expect(secs[2].name).toBe('3 · Jaya he');
    expect(secs.flatMap((s) => s.noteIds).sort((a, b) => a - b)).toEqual(tl.notes.map((x) => x.id).sort((a, b) => a - b));
    expect(stepForSection(l, secs[2])?.title).toBe('Jaya he');
    // toggling the same note again removes the boundary; the first step can never be removed
    expect(toggleStepAt(l, tl, target).steps).toHaveLength(n);
    expect(toggleStepAt(l, tl, l.steps[0].startNoteId).steps).toHaveLength(n + 1);
    expect(checkLesson(l, tl)).toEqual([]);
  });

  it("the teacher's mastery threshold overrides the engine default", () => {
    const test = (accuracy: number, at: number): AttemptLike => ({ mode: 'test', tempo: 1, at, accuracy, timing: 0.95, criticalMissed: 0 });
    const attempts = [test(0.86, 1), test(0.88, 2)];
    const l = { ...draft(), mastery: { minAccuracy: 0.85, minTiming: 0.9, passesToMaster: 2, criticalMissesAllowed: 0 } };
    expect(stageFor(attempts).stage).toBe('learning'); // default needs 95 % right notes
    expect(stageFor(attempts, lessonMastery(l)).stage).toBe('mastered'); // teacher: 85 %, 2 passes
    expect(isPassingTest(test(0.86, 3), lessonMastery(l))).toBe(true);
    expect(lessonMastery(null).minAccuracy).toBe(0.95);
  });

  it('critical notes: automatic until the teacher marks one, then exactly the teacher’s list', () => {
    const l = draft();
    const sec = lessonSections(tl, l)[0];
    const notes = sectionNotes(tl, sec);
    expect(lessonCritical(tl, notes, l)).toEqual(criticalNoteIds(tl, notes));
    const pick = notes.find((n) => !criticalNoteIds(tl).has(n.id))!;
    const marked = toggleCritical(l, tl, pick.id);
    expect(lessonCritical(tl, notes, marked).has(pick.id)).toBe(true);
    expect(lessonCritical(tl, notes, toggleCritical(marked, tl, pick.id)).has(pick.id)).toBe(false);
  });

  it('flags a lesson whose note ids do not fit the song', () => {
    const l = { ...draft(), steps: [...draft().steps, { startNoteId: 99999, title: '', instructions: '' }], criticalNoteIds: [99998] };
    expect(checkLesson(l, tl).map((i) => i.kind)).toEqual(['missingStartNote', 'missingCriticalNote']);
  });
});
