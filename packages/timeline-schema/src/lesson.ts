import { z } from 'zod';

/**
 * Lesson package (plan C6.1): a teacher's lesson as one self-contained JSON file, so it works
 * offline and can be shared before any cloud exists. It references its source (a bundled example,
 * or the MIDI file itself embedded as base64) and stores only the teacher's decisions: steps with
 * instructions, mastery rules, schedule, tempo and critical notes. Note ids refer to the lesson
 * timeline built from the source with `selection` (the builders are deterministic).
 */
export const LESSON_KIND = 'keysutra-lesson';
export const LESSON_VERSION = 1;
/** the embedded MIDI file is limited so a lesson stays easy to share */
export const LESSON_MAX_MIDI_BYTES = 5 * 1024 * 1024;

export const LessonSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('example'), name: z.string().min(1).max(200) }),
  z.object({
    kind: z.literal('midi'),
    fileName: z.string().min(1).max(200),
    /** content hash of the original file (as the library computes it) */
    hash: z.string().min(8).max(80),
    base64: z
      .string()
      .min(8)
      .max(Math.ceil((LESSON_MAX_MIDI_BYTES * 4) / 3) + 8)
      .refine((s) => s.startsWith('TVRoZA'), 'not a standard MIDI file'), // "MThd"
  }),
]);
export type LessonSource = z.infer<typeof LessonSourceSchema>;

export const LessonStepSchema = z.object({
  /** the note id this step starts on (the first step starts on the first note) */
  startNoteId: z.number().int().nonnegative(),
  title: z.string().max(80).default(''),
  instructions: z.string().max(2000).default(''),
});
export type LessonStep = z.infer<typeof LessonStepSchema>;

export const LessonMasterySchema = z.object({
  minAccuracy: z.number().min(0.3).max(1),
  minTiming: z.number().min(0.3).max(1),
  passesToMaster: z.number().int().min(1).max(10),
  criticalMissesAllowed: z.number().int().min(0).max(10),
});
export type LessonMastery = z.infer<typeof LessonMasterySchema>;

export const LessonSchema = z.object({
  kind: z.literal(LESSON_KIND),
  version: z.literal(LESSON_VERSION),
  id: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  author: z.string().max(80).default(''),
  createdAt: z.number(),
  updatedAt: z.number(),
  source: LessonSourceSchema,
  selection: z.enum(['lead', 'all']).default('lead'),
  hands: z.enum(['R', 'L', 'both']).default('R'),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']).default('beginner'),
  steps: z.array(LessonStepSchema).min(1).max(200),
  mastery: LessonMasterySchema,
  schedule: z.object({
    plan: z.enum(['single', 'bracket']).default('single'),
    /** bracketed plan: practise each new section joined with the one before */
    joinPrevious: z.boolean().default(true),
  }),
  tempo: z.object({
    /** where the learner starts (1 = the song's tempo) */
    start: z.number().min(0.25).max(1.5),
    /** the tempo the lesson is aiming for */
    target: z.number().min(0.25).max(1.5),
  }),
  /** notes a test must not miss; absent = the engine's automatic choice */
  criticalNoteIds: z.array(z.number().int().nonnegative()).max(5000).optional(),
  provenance: z.literal('userEdit').default('userEdit'),
});
export type Lesson = z.infer<typeof LessonSchema>;

/** parse a lesson file's text; throws with a readable message when it is not a valid lesson */
export function parseLesson(text: string): Lesson {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not a KeySutra lesson (it is not JSON).');
  }
  const r = LessonSchema.safeParse(raw);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new Error(`This lesson file is not valid: ${first.path.join('.') || 'file'} — ${first.message}`);
  }
  return r.data;
}

/** the file's text: stable key order, readable */
export function serializeLesson(lesson: Lesson): string {
  return JSON.stringify(LessonSchema.parse(lesson), null, 1) + '\n';
}
