import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { TempoMapCore } from '@keysutra/music-core';
import { PracticeClock } from './practice-clock';

// 4/4, 480 tpb: 120 BPM for 8 beats, then 90 BPM
const map = new TempoMapCore(480, new Map([[0, 500_000], [3840, 666_667]]), [{ tick: 0, numerator: 4, denominator: 4 }]);
const mk = () => new PracticeClock({ now: () => 0, secToTick: (s) => map.secToTick(s), tickToSec: (t) => map.tickToSec(t) });

describe('PracticeClock (L2.2)', () => {
  it('round-trips tick → host → tick within 0.5 ms at any tempo scale', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 20_000 }), fc.float({ min: Math.fround(0.25), max: Math.fround(1.5), noNaN: true }), (tick, scale) => {
        const c = mk();
        c.start(0, 1000, scale);
        const host = c.hostAtTick(tick);
        const back = c.tickAt(host);
        const msPerTick = (map.tickToSec(tick + 1) - map.tickToSec(tick)) * 1000 / scale;
        expect(Math.abs(back - tick) * msPerTick).toBeLessThan(0.5);
      }),
    );
  });

  it('pause/resume keeps song time continuous', () => {
    const c = mk();
    c.start(10, 0, 0.5);
    expect(c.songAt(2000)).toBeCloseTo(11, 9); // 2 s real at half speed
    c.pause(2000);
    expect(c.songAt(9000)).toBeCloseTo(11, 9); // frozen while paused
    c.resume(9000);
    expect(c.songAt(11000)).toBeCloseTo(12, 9);
    expect(c.hostAt(12)).toBeCloseTo(11000, 6);
  });

  it('an immediate tempo change keeps time continuous at the change', () => {
    const c = mk();
    c.start(0, 0, 1);
    c.setTempoScale(0.5, 4000);
    expect(c.songAt(4000)).toBeCloseTo(4, 9);
    expect(c.songAt(6000)).toBeCloseTo(5, 9);
  });

  it('a tempo change requested mid-bar lands exactly on the next bar line', () => {
    const c = mk();
    c.start(0, 0, 1);
    const nextBar = map.tickToSec(1920); // bar 2 at 120 BPM = 2.0 s
    c.setTempoScale(0.5, 1300, nextBar); // asked at 1.3 s
    expect(c.songAt(1900)).toBeCloseTo(1.9, 9); // still the old tempo
    expect(c.songAt(2000)).toBeCloseTo(2.0, 9); // the bar line, continuous
    expect(c.songAt(4000)).toBeCloseTo(3.0, 9); // half speed after it
    expect(c.hostAt(3)).toBeCloseTo(4000, 6);
    expect(c.tempoScale).toBe(1);
    c.setTempoScale(0.8, 5000); // applying another change first commits the pending one
    expect(c.songAt(5000)).toBeCloseTo(3.5, 9);
    expect(c.songAt(6000)).toBeCloseTo(4.3, 9);
  });

  it('host times across the song-tempo change (120 → 90 BPM) map to the right ticks', () => {
    const c = mk();
    c.start(0, 0, 1);
    expect(c.tickAt(4000)).toBeCloseTo(3840, 3); // 8 beats at 120 BPM = 4 s
    expect(c.tickAt(4000 + 666.667)).toBeCloseTo(3840 + 480, 0); // one 90-BPM beat later
  });
});
