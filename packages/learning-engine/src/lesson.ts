/**
 * Custom lessons (plan C6.1): turn a teacher's lesson package into what the learning loop uses —
 * practice sections (the steps), mastery rules, the critical notes a test must not miss, and the
 * starting tempo — and build a first draft of a lesson from a song.
 */
import { LESSON_KIND, LESSON_VERSION, LessonSchema, type Lesson, type LessonSource, type Timeline, type TimelineNote } from '@keysutra/timeline-schema';
import { buildSections, type LearnSection, type SectionEdits } from './sections';
import { DEFAULT_MASTERY_RULES, criticalNoteIds, type MasteryRules } from './progress';

export type { Lesson } from '@keysutra/timeline-schema';

/** the lesson's steps as practice sections over its timeline */
export function lessonSections(timeline: Timeline, lesson: Pick<Lesson, 'steps'>, edits?: SectionEdits): LearnSection[] {
  return buildSections(timeline, { steps: lesson.steps.map((s, i) => ({ startNoteId: s.startNoteId, name: s.title || `Step ${i + 1}` })), edits });
}

/** the teacher's mastery rules override the engine defaults */
export function lessonMastery(lesson?: Pick<Lesson, 'mastery'> | null): MasteryRules {
  return lesson ? { ...DEFAULT_MASTERY_RULES, ...lesson.mastery } : DEFAULT_MASTERY_RULES;
}

/** critical notes for a section: the teacher's list when the lesson has one, else automatic */
export function lessonCritical(timeline: Timeline, notes: TimelineNote[], lesson?: Pick<Lesson, 'criticalNoteIds'> | null): Set<number> {
  if (!lesson?.criticalNoteIds) return criticalNoteIds(timeline, notes);
  const ids = new Set(notes.map((n) => n.id));
  return new Set(lesson.criticalNoteIds.filter((id) => ids.has(id)));
}

/** the step whose section a note id belongs to (for showing its instructions) */
export function stepForSection(lesson: Pick<Lesson, 'steps'>, section: Pick<LearnSection, 'noteIds'>): Lesson['steps'][number] | undefined {
  const ids = new Set(section.noteIds);
  return lesson.steps.find((s) => ids.has(s.startNoteId));
}

export interface LessonIssue {
  kind: 'missingStartNote' | 'missingCriticalNote' | 'firstStepLate';
  message: string;
}

/**
 * Check a lesson against the timeline its source builds today. Note ids are stable as long as the
 * source and selection are, so issues only appear for hand-edited or mismatched files.
 */
export function checkLesson(lesson: Lesson, timeline: Timeline): LessonIssue[] {
  const ids = new Set(timeline.notes.map((n) => n.id));
  const out: LessonIssue[] = [];
  lesson.steps.forEach((s, i) => {
    if (!ids.has(s.startNoteId)) out.push({ kind: 'missingStartNote', message: `Step ${i + 1} starts on note ${s.startNoteId}, which this song does not have.` });
  });
  const missing = (lesson.criticalNoteIds ?? []).filter((id) => !ids.has(id));
  if (missing.length) out.push({ kind: 'missingCriticalNote', message: `${missing.length} critical note${missing.length > 1 ? 's are' : ' is'} not in this song.` });
  const first = [...timeline.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch)[0];
  const firstStep = lesson.steps.map((s) => timeline.notes.find((n) => n.id === s.startNoteId)).filter(Boolean).sort((a, b) => a!.start - b!.start)[0];
  if (first && firstStep && firstStep.start - first.start > 1e-6) out.push({ kind: 'firstStepLate', message: 'The notes before the first step are not in any step; they are added to step 1.' });
  return out;
}

/** a first draft: the automatic sections as steps, default rules, the song's own tempo as target */
export function draftLesson(opts: { id: string; title: string; source: LessonSource; timeline: Timeline; selection?: 'lead' | 'all'; now?: number }): Lesson {
  const sections = buildSections(opts.timeline, { size: 'medium' });
  const now = opts.now ?? Date.now();
  return LessonSchema.parse({
    kind: LESSON_KIND,
    version: LESSON_VERSION,
    id: opts.id,
    title: opts.title,
    author: '',
    createdAt: now,
    updatedAt: now,
    source: opts.source,
    selection: opts.selection ?? 'lead',
    hands: 'R',
    difficulty: 'beginner',
    steps: sections.map((s) => ({ startNoteId: s.noteIds[0], title: '', instructions: '' })),
    mastery: { ...DEFAULT_MASTERY_RULES },
    schedule: { plan: 'single', joinPrevious: true },
    tempo: { start: 0.6, target: 1 },
  });
}

/** add or remove a step boundary at a note (the first step always stays) */
export function toggleStepAt(lesson: Lesson, timeline: Timeline, noteId: number): Lesson {
  const sorted = [...timeline.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const note = sorted.find((n) => n.id === noteId);
  if (!note) return lesson;
  // a chord is never split: use the onset's lowest id as the step start
  const chord = sorted.filter((n) => Math.abs(n.start - note.start) < 1e-6).map((n) => n.id);
  const has = lesson.steps.findIndex((s) => chord.includes(s.startNoteId));
  const firstOnset = sorted[0] && Math.abs(sorted[0].start - note.start) < 1e-6;
  if (has >= 0) {
    if (firstOnset || lesson.steps.length <= 1) return lesson;
    return { ...lesson, steps: lesson.steps.filter((_, i) => i !== has) };
  }
  const order = new Map(sorted.map((n, i) => [n.id, i]));
  const steps = [...lesson.steps, { startNoteId: chord[0], title: '', instructions: '' }].sort((a, b) => (order.get(a.startNoteId) ?? 0) - (order.get(b.startNoteId) ?? 0));
  return { ...lesson, steps };
}

/** mark or unmark a note as critical (switches the lesson from automatic to the teacher's list) */
export function toggleCritical(lesson: Lesson, timeline: Timeline, noteId: number): Lesson {
  const current = lesson.criticalNoteIds ?? [...criticalNoteIds(timeline)];
  const set = new Set(current);
  if (set.has(noteId)) set.delete(noteId);
  else set.add(noteId);
  return { ...lesson, criticalNoteIds: [...set].sort((a, b) => a - b) };
}
