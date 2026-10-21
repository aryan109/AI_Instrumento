import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildPerformanceTimeline } from '@keysutra/music-core';
import { PracticeClock } from './practice-clock';
import { metronomeClicks } from './metronome';
import { simplifyTempo } from './tempo';

const tl = buildPerformanceTimeline(readFileSync(path.resolve(__dirname, '../../../fixtures/midi/tempo_change_mid_song.mid')), 'tempo_change_mid_song.mid', 'all');

function clicks(beats: typeof tl.beats, scale: number) {
  const clock = new PracticeClock({ now: () => 0 });
  const from = beats[0].t;
  clock.start(from, 1000, scale);
  return metronomeClicks(beats, clock, from, beats[beats.length - 1].t, 5, 900);
}

describe('metronome schedule (L2.5)', () => {
  it('follows the tempo map across a tempo change (100 → 140 BPM), at any practice tempo', () => {
    for (const scale of [1, 0.5, 0.75]) {
      const c = clicks(tl.beats, scale);
      expect(c.length).toBe(tl.beats.length);
      const gaps = c.slice(1).map((x, i) => x.at - c[i].at);
      // every click sits on its beat: gap = beat length / tempo scale (within 1 ms)
      c.slice(1).forEach((x, i) => expect(Math.abs(gaps[i] - (x.song - c[i].song) / scale)).toBeLessThan(1e-3));
      const before = gaps[2];
      const after = gaps[gaps.length - 2];
      expect(before).toBeCloseTo(0.6 / scale, 3); // 100 BPM
      expect(after).toBeCloseTo(60 / 140 / scale, 3); // 140 BPM
      // the first click is the song time the clock started at, 100 ms after "now" in audio time
      expect(c[0].at).toBeCloseTo(5 + 0.1, 6);
    }
  });

  it('accents downbeats only', () => {
    const c = clicks(tl.beats, 1);
    expect(c.filter((x) => x.accent).length).toBe(tl.beats.filter((b) => b.beat === 1).length);
    expect(c[0].accent).toBe(tl.beats[0].beat === 1);
  });

  it('steady tempo: one constant interval', () => {
    const c = clicks(simplifyTempo(tl).beats, 1);
    const gaps = c.slice(1).map((x, i) => x.at - c[i].at);
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-5);
  });

  it('never schedules a click in the past', () => {
    const clock = new PracticeClock({ now: () => 0 });
    clock.start(tl.beats[4].t, 0, 1);
    const c = metronomeClicks(tl.beats, clock, tl.beats[0].t, tl.beats[10].t, 10, 0);
    expect(c.every((x) => x.at > 10)).toBe(true);
  });
});
