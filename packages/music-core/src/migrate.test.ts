import { describe, it, expect } from 'vitest';
import { CanonicalTimelineSchema, type Timeline } from '@keysutra/timeline-schema';
import { migrateV1toV2 } from './migrate';

describe('Timeline v1 → v2 migration (uses the shared sectioning)', () => {
  const dummyV1: Timeline = {
    version: 1,
    meta: {
      title: 'Test Melody',
      sourceFile: 'test.mid',
      durationSec: 10,
      trimStart: 0,
      trimEnd: 10,
      firstNote: 0.5,
      lastNote: 9.5,
      bpm: 120,
      timeSig: [4, 4],
      key: 'C',
      keyTonicPc: 0,
      pitchMin: 60,
      pitchMax: 72,
      noteCount: 4,
      selection: 'lead',
    },
    parts: [
      {
        id: 'lead',
        name: 'Piano Lead',
        role: 'PIANO_LEAD',
        trackIds: [0],
        noteCount: 4,
        score: 1,
        confidence: 1,
        features: {},
        included: true,
      },
    ],
    notes: [
      { id: 1, pitch: 60, start: 0.5, end: 1.0, keyUp: 1.0, velocity: 80, hand: 'R', part: 'lead', phraseId: 1 },
      { id: 2, pitch: 62, start: 1.5, end: 2.0, keyUp: 2.0, velocity: 85, hand: 'R', part: 'lead', phraseId: 1 },
      { id: 3, pitch: 64, start: 2.5, end: 3.0, keyUp: 3.0, velocity: 90, hand: 'R', part: 'lead', phraseId: 1 },
      { id: 4, pitch: 65, start: 3.5, end: 4.0, keyUp: 4.0, velocity: 95, hand: 'R', part: 'lead', phraseId: 1 },
    ],
    beats: [],
    phrases: [{ id: 1, start: 0.5, end: 4.0, peakVelocity: 95, peakNoteId: 4 }],
    dynamics: { t0: 0, dt: 0.1, values: [0.5] },
    camera: [],
    cues: [],
    seed: 42,
  };

  it('migrates timeline v1 to canonical timeline v2 conforming to schema', () => {
    const v2 = migrateV1toV2(dummyV1);
    expect(v2.schemaVersion).toBe(2);
    expect(v2.notes.length).toBe(4);
    expect(v2.segments.length).toBeGreaterThan(0);
    expect(v2.segments.every((seg) => seg.noteCount > 0)).toBe(true);
    expect(v2.notes[0].pitch).toBe(60);
    expect(v2.notes[0].bar).toBe(1);

    const parsed = CanonicalTimelineSchema.parse(v2);
    expect(parsed.id).toBe(v2.id);
  });
});
