import { z } from 'zod';
import type { Timeline as TimelineV1, TimelineNote as TimelineNoteV1 } from './index';

export const TIMELINE_V2_VERSION = 2;

export const ProvenanceSchema = z.enum(['source', 'userEdit', 'generated']);
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const SourceMediaSchema = z.object({
  id: z.string(),
  sha256: z.string(),
  originalFileName: z.string(),
  format: z.enum(['smf0', 'smf1', 'audio']),
  sizeBytes: z.number(),
  importedAt: z.number(),
  schemaVersion: z.literal(2).default(2),
  rev: z.number().default(1),
});
export type SourceMedia = z.infer<typeof SourceMediaSchema>;

export const TempoEventSchema = z.object({
  tick: z.number(),
  usPerBeat: z.number(), // microseconds per quarter note (e.g. 500,000 for 120 bpm)
  bpm: z.number(),
});
export type TempoEvent = z.infer<typeof TempoEventSchema>;

export const TimeSignatureEventSchema = z.object({
  tick: z.number(),
  numerator: z.number(),
  denominator: z.number(),
});
export type TimeSignatureEvent = z.infer<typeof TimeSignatureEventSchema>;

export const KeySignatureEventSchema = z.object({
  tick: z.number(),
  key: z.string(), // e.g. "C", "Am", "F#m"
  scale: z.enum(['major', 'minor']).default('major'),
});
export type KeySignatureEvent = z.infer<typeof KeySignatureEventSchema>;

export const TempoMapSchema = z.object({
  ticksPerBeat: z.number().default(480),
  tempos: z.array(TempoEventSchema),
  timeSignatures: z.array(TimeSignatureEventSchema),
  keySignatures: z.array(KeySignatureEventSchema).default([]),
});
export type TempoMap = z.infer<typeof TempoMapSchema>;

export const CanonicalNoteSchema = z.object({
  noteId: z.string(), // stable hash: sourceHash-track-tick-pitch-occurrence
  pitch: z.number().int().min(0).max(127),
  velocity: z.number().int().min(0).max(127),
  startTick: z.number(),
  endTick: z.number(), // sustain-extended tick
  keyUpTick: z.number(), // physical key release tick
  bar: z.number(),
  beat: z.number(),
  beatFraction: z.number(), // 0.0 to 1.0 within the beat
  trackId: z.number(),
  channel: z.number(),
  program: z.number().default(0),
  partId: z.string(),
  hand: z.enum(['L', 'R']).default('R'),
  provenance: ProvenanceSchema.default('source'),
});
export type CanonicalNote = z.infer<typeof CanonicalNoteSchema>;

export const PartSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(['PIANO_LEAD', 'PIANO', 'GUITAR', 'BASS', 'DRUMS', 'OTHER']),
  trackIds: z.array(z.number()),
  noteCount: z.number(),
  score: z.number().default(1),
  confidence: z.number().default(1),
  included: z.boolean().default(true),
});
export type Part = z.infer<typeof PartSchema>;

export const SegmentSchema = z.object({
  id: z.string(),
  index: z.number(),
  name: z.string(),
  startTick: z.number(),
  endTick: z.number(),
  startBar: z.number(),
  endBar: z.number(),
  noteCount: z.number(),
  isCritical: z.boolean().default(false),
  provenance: ProvenanceSchema.default('generated'),
});
export type Segment = z.infer<typeof SegmentSchema>;

export const ScheduleStepKindSchema = z.enum(['learn', 'join', 'cumulative', 'review']);
export type ScheduleStepKind = z.infer<typeof ScheduleStepKindSchema>;

export const ScheduleStepSchema = z.object({
  stepId: z.string(),
  kind: ScheduleStepKindSchema,
  segmentIndices: z.array(z.number()),
  targetTempo: z.number().default(1.0),
  label: z.string(),
});
export type ScheduleStep = z.infer<typeof ScheduleStepSchema>;

export const PracticeAttemptSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  segmentIndex: z.number(),
  stepId: z.string().optional(),
  timestamp: z.number(),
  tempoScale: z.number(),
  pitchAccuracy: z.number(), // 0.0 - 1.0
  timingAccuracy: z.number(), // 0.0 - 1.0
  correctCount: z.number(),
  wrongPitchCount: z.number(),
  earlyCount: z.number(),
  lateCount: z.number(),
  missedCount: z.number(),
  extraCount: z.number(),
  missedCriticalNotes: z.number().default(0),
  passed: z.boolean(),
  mode: z.enum(['full', 'rhythm', 'wait']).default('full'),
  inputSource: z.enum(['midi', 'virtual', 'computerKeys']).default('midi'),
});
export type PracticeAttempt = z.infer<typeof PracticeAttemptSchema>;

export const MasteryStateSchema = z.object({
  segmentIndex: z.number(),
  status: z.enum(['notStarted', 'learning', 'passed', 'mastered']).default('notStarted'),
  consecutivePasses: z.number().default(0),
  bestPitchAccuracy: z.number().default(0),
  bestTimingAccuracy: z.number().default(0),
  highestTempoMastered: z.number().default(0),
  lastAttemptAt: z.number().optional(),
});
export type MasteryState = z.infer<typeof MasteryStateSchema>;

export const CanonicalTimelineSchema = z.object({
  id: z.string(),
  schemaVersion: z.literal(2).default(2),
  source: SourceMediaSchema,
  tempoMap: TempoMapSchema,
  parts: z.array(PartSchema),
  notes: z.array(CanonicalNoteSchema),
  segments: z.array(SegmentSchema),
  meta: z.object({
    title: z.string(),
    totalTicks: z.number(),
    durationSec: z.number(),
    key: z.string().nullable().default(null),
    bpm: z.number(),
    pitchMin: z.number(),
    pitchMax: z.number(),
    totalNotes: z.number(),
  }),
  rev: z.number().default(1),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type CanonicalTimeline = z.infer<typeof CanonicalTimelineSchema>;

/** Runtime derived note with absolute seconds computed for a given tempo transform */
export interface TimedNote extends CanonicalNote {
  startSec: number;
  endSec: number;
  keyUpSec: number;
}
