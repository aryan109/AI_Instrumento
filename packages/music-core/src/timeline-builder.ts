/**
 * Builds a Canonical Timeline v2 from parsed SMF data.
 */

import type { CanonicalNote, CanonicalTimeline, SourceMedia } from '@keysutra/timeline-schema';
import { classifyTracks } from './lead-detection';
import { segmentNotes } from './segmentation';
import type { ParsedSmf } from './smf-parser';
import { TempoMapCore } from './tempo-map';

export function buildCanonicalTimeline(
  smf: ParsedSmf,
  source: SourceMedia,
  projectId = `project-${source.id}`,
): CanonicalTimeline {
  const tempoMapCore = new TempoMapCore(smf.ticksPerBeat, smf.tempoEvents, smf.timeSignatures);
  const parts = classifyTracks(smf.tracks);

  const notes: CanonicalNote[] = [];
  let noteIndex = 0;

  for (const trk of smf.tracks) {
    const part = parts.find((p) => p.trackIds.includes(trk.index));
    const partId = part ? part.id : `part-${trk.index}`;

    for (const raw of trk.notes) {
      const { bar, beat, beatFraction } = tempoMapCore.tickToBarBeat(raw.startTick);
      const noteId = `${source.sha256.slice(0, 8)}-${trk.index}-${raw.startTick}-${raw.pitch}-${noteIndex++}`;

      notes.push({
        noteId,
        pitch: raw.pitch,
        velocity: raw.velocity,
        startTick: raw.startTick,
        endTick: raw.endTick,
        keyUpTick: raw.keyUpTick,
        bar,
        beat,
        beatFraction,
        trackId: trk.index,
        channel: raw.channel,
        program: trk.program ?? 0,
        partId,
        hand: raw.pitch >= 60 ? 'R' : 'L',
        provenance: 'source',
      });
    }
  }

  notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
  const segments = segmentNotes(notes, tempoMapCore, smf.totalTicks);

  const durationSec = tempoMapCore.tickToSec(smf.totalTicks);
  const firstTempo = smf.tempoEvents.get(0) ?? 500_000;
  const initialBpm = Math.round(60_000_000 / firstTempo);
  const pitches = notes.map((n) => n.pitch);
  const pitchMin = pitches.length > 0 ? Math.min(...pitches) : 21;
  const pitchMax = pitches.length > 0 ? Math.max(...pitches) : 108;

  const keySig = smf.keySignatures[0]?.key ?? null;
  const now = Date.now();

  return {
    id: projectId,
    schemaVersion: 2,
    source,
    tempoMap: {
      ticksPerBeat: smf.ticksPerBeat,
      tempos: Array.from(smf.tempoEvents.entries()).map(([tick, usPerBeat]) => ({
        tick,
        usPerBeat,
        bpm: Math.round(60_000_000 / usPerBeat),
      })),
      timeSignatures: smf.timeSignatures,
      keySignatures: smf.keySignatures,
    },
    parts,
    notes,
    segments,
    meta: {
      title: source.originalFileName.replace(/\.(mid|midi)$/i, ''),
      totalTicks: smf.totalTicks,
      durationSec,
      key: keySig,
      bpm: initialBpm,
      pitchMin,
      pitchMax,
      totalNotes: notes.length,
    },
    rev: 1,
    createdAt: now,
    updatedAt: now,
  };
}
