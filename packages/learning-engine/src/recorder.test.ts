import { describe, it, expect } from 'vitest';
import { parseSmf, smfToSeconds, writeSmf, buildPerformanceTimeline } from '@keysutra/music-core';
import { PerformanceRecorder } from './recorder';

describe('performance recording → MIDI (P4.5)', () => {
  it('pairs presses into notes from the first press; held keys end at stop', () => {
    const r = new PerformanceRecorder();
    r.noteOn(60, 90, 1000);
    r.noteOn(64, 80, 1250);
    r.noteOff(60, 1500);
    r.noteOn(60, 100, 1600); // re-strike
    r.noteOff(64, 2000);
    const notes = r.stop(2600); // 60 still held
    expect(notes).toEqual([
      { pitch: 60, velocity: 90, start: 0, end: 0.5 },
      { pitch: 64, velocity: 80, start: 0.25, end: 1 },
      { pitch: 60, velocity: 100, start: 0.6, end: 1.6 },
    ]);
    r.noteOn(70, 90, 3000); // ignored after stop
    expect(r.stop(4000)).toHaveLength(3);
  });

  it('the written MIDI file parses back to the same notes within 1 ms', () => {
    const notes = Array.from({ length: 40 }, (_, i) => ({ pitch: 48 + ((i * 7) % 30), velocity: 30 + i * 2, start: i * 0.1373, end: i * 0.1373 + 0.05 + (i % 5) * 0.21 }));
    const bytes = writeSmf(notes, { bpm: 120 });
    const parsed = smfToSeconds(parseSmf(bytes));
    const back = parsed.tracks.flatMap((t) => t.notes).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    const want = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    expect(back).toHaveLength(40);
    back.forEach((n, i) => {
      expect([n.pitch, n.velocity]).toEqual([want[i].pitch, want[i].velocity]);
      expect(Math.abs(n.start - want[i].start)).toBeLessThan(1e-3);
      expect(Math.abs(n.keyUp - want[i].end)).toBeLessThan(1e-3);
    });
    expect(parsed.tracks[0].name).toBe('Performance');
  });

  it('optional quantisation snaps to the grid; the file becomes a lesson like any import', () => {
    const bytes = writeSmf([{ pitch: 60, velocity: 90, start: 0.13, end: 0.36 }], { bpm: 120, quantize: 4 });
    const n = smfToSeconds(parseSmf(bytes)).tracks[0].notes[0];
    expect(n.start).toBeCloseTo(0.125, 6);
    expect(n.keyUp).toBeCloseTo(0.375, 6);
    const tl = buildPerformanceTimeline(writeSmf([{ pitch: 60, velocity: 90, start: 0, end: 0.5 }, { pitch: 64, velocity: 90, start: 0.5, end: 1 }]), 'my_performance.mid');
    expect(tl.meta.noteCount).toBe(2);
    expect(tl.meta.title).toBe('My Performance');
  });
});
