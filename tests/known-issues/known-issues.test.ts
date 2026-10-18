/**
 * Executable known issues (docs/known-issues.md).
 *
 * Each test states the CORRECT behaviour and is marked `it.fails` because the bug still exists, so the
 * suite stays green while the issue is open. When a fix lands, the test starts passing, `it.fails`
 * then reports a failure: remove the `.fails` marker and close the issue in docs/known-issues.md.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { scoreAttempt, type InputEvent } from '../../packages/learning-engine/src/index';
import { parseSmf, buildCanonicalTimeline } from '../../packages/music-core/src/index';
import type { SourceMedia, TimedNote } from '../../packages/timeline-schema/src/index';

const note = (id: string, pitch: number, startSec: number): TimedNote => ({
  noteId: id,
  pitch,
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
  partId: 'lead',
  hand: 'R',
  provenance: 'source',
  startSec,
  endSec: startSec + 0.4,
  keyUpSec: startSec + 0.4,
});
const press = (pitch: number, hostTime: number): InputEvent => ({ source: 'midi', deviceId: 'd', pitch, velocity: 80, kind: 'on', hostTime });

describe('KI-002 scoring assigns each press to the note it was meant for', () => {
  it.fails('a press 30 ms early for note B is not stolen by note A 170 ms earlier', () => {
    const expected = [
      { note: note('a', 60, 1.0), expectedHostTime: 1000, isCritical: false },
      { note: note('b', 60, 1.2), expectedHostTime: 1200, isCritical: false },
    ];
    const s = scoreAttempt(expected, [press(60, 1170)]);
    expect(s.results.find((r) => r.expectedNoteId === 'b')?.kind).toBe('correct');
    expect(s.results.find((r) => r.expectedNoteId === 'a')?.kind).toBe('missed');
  });
});

describe('KI-003 segmentation never produces empty practice segments', () => {
  it.fails('a song with a silent lead-in (Jan Gan Man lead, first note at 19.2 s) has no 0-note segments', () => {
    const bytes = new Uint8Array(readFileSync(path.resolve(__dirname, '../../examples/jan gan man_piano_lead.mid')));
    const source: SourceMedia = {
      id: 'ki-003',
      sha256: 'ki-003',
      originalFileName: 'jan gan man_piano_lead.mid',
      format: 'smf1',
      sizeBytes: bytes.length,
      importedAt: 0,
      schemaVersion: 2,
      rev: 1,
    };
    const tl = buildCanonicalTimeline(parseSmf(bytes), source);
    expect(tl.notes.length).toBe(131); // parser parity holds; the bug is in segmentation
    expect(tl.segments.filter((s) => s.noteCount === 0)).toEqual([]);
  });
});
