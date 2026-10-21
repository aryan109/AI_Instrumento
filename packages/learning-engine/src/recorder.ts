/**
 * Performance recorder (plan P4.5): note-on / note-off events with host timestamps become notes,
 * relative to the first press. Keys still held when recording stops end at the stop time.
 * Same-pitch re-strikes before the release are paired first-in-first-out, like the MIDI parser.
 */
import type { WrittenNote } from '@keysutra/music-core';

export class PerformanceRecorder {
  private open = new Map<number, { t: number; velocity: number }[]>();
  private notes: { pitch: number; velocity: number; t0: number; t1: number }[] = [];
  private origin: number | null = null;
  private stoppedAt: number | null = null;

  get recording() {
    return this.stoppedAt === null;
  }

  get noteCount() {
    return this.notes.length + [...this.open.values()].reduce((a, q) => a + q.length, 0);
  }

  noteOn(pitch: number, velocity: number, hostMs: number) {
    if (!this.recording) return;
    this.origin ??= hostMs;
    const q = this.open.get(pitch) ?? [];
    q.push({ t: hostMs, velocity });
    this.open.set(pitch, q);
  }

  noteOff(pitch: number, hostMs: number) {
    if (!this.recording) return;
    const q = this.open.get(pitch);
    const on = q?.shift();
    if (!on) return;
    this.notes.push({ pitch, velocity: on.velocity, t0: on.t, t1: Math.max(on.t + 1, hostMs) });
  }

  /** stop and return the notes in seconds from the first press */
  stop(hostMs: number): WrittenNote[] {
    if (this.recording) {
      for (const [pitch, q] of this.open) for (const on of q) this.notes.push({ pitch, velocity: on.velocity, t0: on.t, t1: Math.max(on.t + 1, hostMs) });
      this.open.clear();
      this.stoppedAt = hostMs;
    }
    const o = this.origin ?? 0;
    return this.notes
      .map((n) => ({ pitch: n.pitch, velocity: n.velocity, start: (n.t0 - o) / 1000, end: (n.t1 - o) / 1000 }))
      .sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  }
}
