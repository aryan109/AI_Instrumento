import { describe, it, expect } from 'vitest';
import { energyFrame, KIND, STRIDE, MAX_ENERGY, DEFAULT_ENERGY, type EnergyEvent } from './energy-model';

const ev = (id: number, pitch: number, t0: number, t1 = Infinity, velocity = 100): EnergyEvent => ({ id, pitch, x: pitch * 0.2, w: 0.2, velocity, t0, t1, color: [1, 0.5, 0.2] });

describe('performance energy model (P4.2)', () => {
  it('live: a held key gives a pillar, a ripple and an aura; release fades the pillar out', () => {
    const e = [ev(1, 60, 10)];
    const f = energyFrame(10.2, e);
    expect([f.pillars, f.ripples, f.arcs]).toEqual([1, 1, 0]);
    expect(f.aura).toBeGreaterThan(0);
    e[0].t1 = 10.5; // released
    expect(energyFrame(11.5, e).pillars).toBe(1); // still fading
    expect(energyFrame(12.0, e).pillars).toBe(0); // gone after 1.4 s
    expect(energyFrame(9.9, e).count).toBe(0); // nothing before the onset
  });

  it('a chord gets one arc spanning its outer notes; separate notes get none', () => {
    const chord = [ev(1, 60, 5), ev(2, 64, 5.01), ev(3, 67, 5.02)];
    const f = energyFrame(5.1, chord);
    expect(f.arcs).toBe(1);
    const arc = [...Array(f.count).keys()].map((i) => f.data.subarray(i * STRIDE, i * STRIDE + STRIDE)).find((d) => d[5] === KIND.arc)!;
    expect(arc[0]).toBeCloseTo(12); // lowest x
    expect(arc[7]).toBeCloseTo(67 * 0.2); // highest x
    expect(energyFrame(5.1, [ev(1, 60, 5), ev(2, 64, 5.3)]).arcs).toBe(0);
  });

  it('velocity sets brightness and aura amount; settings switch parts off', () => {
    const soft = energyFrame(1.1, [ev(1, 60, 1, Infinity, 20)]);
    const loud = energyFrame(1.1, [ev(1, 60, 1, Infinity, 127)]);
    expect(loud.aura).toBeGreaterThan(soft.aura);
    expect(loud.data[11]).toBeGreaterThan(soft.data[11]); // pillar intensity
    const off = energyFrame(1.1, [ev(1, 60, 1)], { ...DEFAULT_ENERGY, pillars: false, ripples: false, aura: 0 });
    expect(off.count).toBe(0);
  });

  it('dense passages thin the aura and never overflow the instance buffer', () => {
    const sparse = energyFrame(3, [ev(1, 60, 2.9)]).aura;
    const dense = Array.from({ length: 200 }, (_, i) => ev(i, 40 + (i % 40), 1 + i * 0.01));
    const f = energyFrame(3, dense);
    expect(f.count).toBeLessThanOrEqual(MAX_ENERGY);
    const perNote = f.aura / dense.filter((e) => 3 - e.t0 < 1.8).length;
    expect(perNote).toBeLessThan(sparse);
  });

  it('deterministic: the same events and time give identical instance data', () => {
    const e = Array.from({ length: 30 }, (_, i) => ev(i, 50 + i, i * 0.1, i * 0.1 + 0.4));
    const a = energyFrame(2, e);
    const b = energyFrame(2, e.map((x) => ({ ...x })));
    expect(Array.from(a.data.subarray(0, a.count * STRIDE))).toEqual(Array.from(b.data.subarray(0, b.count * STRIDE)));
  });
});

describe('pack effects (P4.6)', () => {
  const stage = { xLo: 0, xHi: 10 };
  it('rain: a steady field of streaks, deterministic in time, inside the stage', () => {
    const a = energyFrame(12.34, [], { ...DEFAULT_ENERGY, rain: 1 }, undefined, stage);
    expect(a.rain).toBe(90);
    const b = energyFrame(12.34, [], { ...DEFAULT_ENERGY, rain: 1 }, undefined, stage);
    expect(Array.from(a.data.subarray(0, a.count * STRIDE))).toEqual(Array.from(b.data.subarray(0, b.count * STRIDE)));
    for (let i = 0; i < a.count; i++) expect(a.data[i * STRIDE]).toBeGreaterThanOrEqual(0);
    expect(energyFrame(1, [], { ...DEFAULT_ENERGY, rain: 0 }, undefined, stage).rain).toBe(0);
  });

  it('sparkle: fireworks only above loud notes, and only for a moment', () => {
    const loud = ev(1, 60, 5, Infinity, 120);
    const soft = ev(2, 64, 5, Infinity, 70);
    const s = { ...DEFAULT_ENERGY, sparkle: 1 };
    expect(energyFrame(5.4, [loud, soft], s).sparkle).toBe(14);
    expect(energyFrame(5.4, [soft], s).sparkle).toBe(0);
    expect(energyFrame(6.5, [loud], s).sparkle).toBe(0);
  });
});
