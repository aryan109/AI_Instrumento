/**
 * Timeline v1 (seconds, analyzer score.json) → canonical Timeline v2 (ticks).
 * Lives in music-core (not timeline-schema) because it needs musical logic: tempo maps and sectioning.
 */
import type {
  CanonicalNote,
  CanonicalTimeline,
  Part,
  Segment,
  TempoMap,
  Timeline as TimelineV1,
} from '@keysutra/timeline-schema';
import { TempoMapCore } from './tempo-map';
import { segmentNotes } from './segmentation';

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

  // sections come from the one shared algorithm (planSections), never fixed bar blocks
  const tempoMapCore = new TempoMapCore(tpb, new Map([[0, usPerBeat]]), tempoMap.timeSignatures);
  const segments: Segment[] = segmentNotes(notes, tempoMapCore, totalTicks);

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
