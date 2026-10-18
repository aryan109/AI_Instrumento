import { describe, it, expect } from 'vitest';
import {
  parseSmf,
  TempoMapCore,
  segmentNotes,
  splitSegment,
  mergeSegments,
  buildCanonicalTimeline,
} from './index';
import type { CanonicalNote, SourceMedia } from '@keysutra/timeline-schema';

describe('Music Core: TempoMap & Segmentation', () => {
  it('correctly maps ticks to seconds and bar.beat at 120 bpm', () => {
    const tempoEvents = new Map<number, number>([[0, 500_000]]); // 120 bpm (0.5s per quarter note)
    const map = new TempoMapCore(480, tempoEvents, [{ tick: 0, numerator: 4, denominator: 4 }]);

    expect(map.tickToSec(0)).toBe(0);
    expect(map.tickToSec(480)).toBeCloseTo(0.5);
    expect(map.tickToSec(960)).toBeCloseTo(1.0);

    expect(map.secToTick(0.5)).toBeCloseTo(480);
    expect(map.secToTick(1.0)).toBeCloseTo(960);

    const bb0 = map.tickToBarBeat(0);
    expect(bb0.bar).toBe(1);
    expect(bb0.beat).toBe(1);

    const bb1 = map.tickToBarBeat(480);
    expect(bb1.bar).toBe(1);
    expect(bb1.beat).toBe(2);

    const bbBar2 = map.tickToBarBeat(1920); // 4 quarter notes = 1920 ticks
    expect(bbBar2.bar).toBe(2);
    expect(bbBar2.beat).toBe(1);
  });

  it('segments notes and verifies segmentation invariants', () => {
    const tempoEvents = new Map<number, number>([[0, 500_000]]);
    const map = new TempoMapCore(480, tempoEvents);

    const notes: CanonicalNote[] = [
      {
        noteId: 'n1',
        pitch: 60,
        velocity: 80,
        startTick: 0,
        endTick: 480,
        keyUpTick: 480,
        bar: 1,
        beat: 1,
        beatFraction: 0,
        trackId: 0,
        channel: 0,
        program: 0,
        partId: 'part-0',
        hand: 'R',
        provenance: 'source',
      },
      {
        noteId: 'n2',
        pitch: 64,
        velocity: 80,
        startTick: 1920,
        endTick: 2400,
        keyUpTick: 2400,
        bar: 2,
        beat: 1,
        beatFraction: 0,
        trackId: 0,
        channel: 0,
        program: 0,
        partId: 'part-0',
        hand: 'R',
        provenance: 'source',
      },
    ];

    const totalTicks = 3840;
    const segments = segmentNotes(notes, map, totalTicks, {
      targetBars: 2,
      minBars: 1,
      maxBars: 4,
      minRestBeats: 1,
    });

    expect(segments.length).toBeGreaterThan(0);
    expect(segments[0].noteCount).toBeGreaterThan(0);

    // Test segment split and merge
    const split = splitSegment(segments, 0, 960);
    expect(split.length).toBe(segments.length + 1);

    const merged = mergeSegments(split, 0);
    expect(merged.length).toBe(segments.length);
  });

  it('builds canonical timeline v2 from synthetic SMF bytes', () => {
    // Construct minimal valid SMF Format 0 file in memory
    // Header: 'MThd' (4 bytes), length 6 (4 bytes), format 0, 1 track, 480 tpb
    // Track: 'MTrk' (4 bytes), length, delta-0 note_on, delta-480 note_off, delta-0 end_of_track
    const trackBytes = [
      0x00, 0x90, 0x3c, 0x60, // delta 0, note on C4, vel 96
      0x83, 0x60, 0x80, 0x3c, 0x40, // delta 480 (VLQ: 0x83 0x60 = 480), note off C4
      0x00, 0xff, 0x2f, 0x00, // delta 0, end of track
    ];

    const file = new Uint8Array([
      0x4d, 0x54, 0x68, 0x64, // 'MThd'
      0x00, 0x00, 0x00, 0x06, // length 6
      0x00, 0x00, // format 0
      0x00, 0x01, // 1 track
      0x01, 0xe0, // 480 tpb
      0x4d, 0x54, 0x72, 0x6b, // 'MTrk'
      0x00, 0x00, 0x00, trackBytes.length,
      ...trackBytes,
    ]);

    const smf = parseSmf(file);
    expect(smf.format).toBe(0);
    expect(smf.ticksPerBeat).toBe(480);
    expect(smf.tracks.length).toBe(1);
    expect(smf.tracks[0].notes.length).toBe(1);
    expect(smf.tracks[0].notes[0].pitch).toBe(60);

    const source: SourceMedia = {
      id: 'test-src',
      sha256: 'dummy-sha256',
      originalFileName: 'mini.mid',
      format: 'smf0',
      sizeBytes: file.length,
      importedAt: Date.now(),
      schemaVersion: 2,
      rev: 1,
    };

    const timeline = buildCanonicalTimeline(smf, source);
    expect(timeline.schemaVersion).toBe(2);
    expect(timeline.notes.length).toBe(1);
    expect(timeline.notes[0].pitch).toBe(60);
    expect(timeline.meta.totalNotes).toBe(1);
  });
});
