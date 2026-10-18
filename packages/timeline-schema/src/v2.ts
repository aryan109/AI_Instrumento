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

/**
 * Migration adapter: Converts legacy Timeline v1 (seconds-based score.json) into Timeline v2.
 */
export function migrateV1toV2(v1: TimelineV1, sourceId = 'migrated-source'): CanonicalTimeline {
  const bpm = v1.meta.bpm || 120;
  const tpb = 480;
  const usPerBeat = Math.round(60_000_000 / bpm);
  const secPerBeat = 60 / bpm;
  const secToTick = (sec: number) => Math.round((sec / secPerBeat) * tpb);

  const tempoMap: TempoMap = {
    ticksPerBeat: tpb,
    tempos: [{ tick: 0, usPerBeat, bpm }],
    timeSignatures: [{ tick: 0, numerator: v1.meta.timeSig?.[0] || 4, denominator: v1.meta.timeSig?.[1] || 4 }],
    keySignatures: v1.meta.key ? [{ tick: 0, key: v1.meta.key, scale: 'major' }] : [],
  };

  const notes: CanonicalNote[] = v1.notes.map((n, idx) => {
    const startTick = secToTick(n.start);
    const endTick = secToTick(n.end);
    const keyUpTick = secToTick(n.keyUp);
    const beatFractionTotal = (n.start / secPerBeat);
    const bar = Math.floor(beatFractionTotal / 4) + 1;
    const beat = (Math.floor(beatFractionTotal) % 4) + 1;
    const beatFraction = beatFractionTotal - Math.floor(beatFractionTotal);

    return {
      noteId: `migrated-${idx}-${startTick}-${n.pitch}`,
      pitch: n.pitch,
      velocity: n.velocity,
      startTick,
      endTick,
      keyUpTick,
      bar,
      beat,
      beatFraction,
      trackId: 0,
      channel: 0,
      program: 0,
      partId: n.part,
      hand: n.hand,
      provenance: 'source',
    };
  });

  const totalTicks = notes.length > 0 ? Math.max(...notes.map((n) => n.endTick)) : 0;

  // Segment every 4 bars
  const totalBars = Math.ceil(totalTicks / (tpb * 4)) || 1;
  const segments: Segment[] = [];
  const barsPerSeg = 4;
  for (let bar = 1, segIdx = 0; bar <= totalBars; bar += barsPerSeg, segIdx++) {
    const sBar = bar;
    const eBar = Math.min(totalBars, bar + barsPerSeg - 1);
    const sTick = (sBar - 1) * tpb * 4;
    const eTick = eBar * tpb * 4;
    const segNotes = notes.filter((n) => n.startTick >= sTick && n.startTick < eTick);
    segments.push({
      id: `seg-${segIdx}`,
      index: segIdx,
      name: `Segment ${String.fromCharCode(65 + (segIdx % 26))}${segIdx >= 26 ? Math.floor(segIdx / 26) : ''}`,
      startTick: sTick,
      endTick: eTick,
      startBar: sBar,
      endBar: eBar,
      noteCount: segNotes.length,
      isCritical: false,
      provenance: 'generated',
    });
  }

  const parts: Part[] = v1.parts.map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    trackIds: p.trackIds,
    noteCount: p.noteCount,
    score: p.score,
    confidence: p.confidence,
    included: p.included,
  }));

  const now = Date.now();
  return {
    id: `project-${v1.meta.sourceFile || 'unknown'}`,
    schemaVersion: 2,
    source: {
      id: sourceId,
      sha256: 'legacy-migrated',
      originalFileName: v1.meta.sourceFile,
      format: 'smf1',
      sizeBytes: 0,
      importedAt: now,
      schemaVersion: 2,
      rev: 1,
    },
    tempoMap,
    parts,
    notes,
    segments,
    meta: {
      title: v1.meta.title,
      totalTicks,
      durationSec: v1.meta.durationSec,
      key: v1.meta.key,
      bpm,
      pitchMin: v1.meta.pitchMin,
      pitchMax: v1.meta.pitchMax,
      totalNotes: notes.length,
    },
    rev: 1,
    createdAt: now,
    updatedAt: now,
  };
}
