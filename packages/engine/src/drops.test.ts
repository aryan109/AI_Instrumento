import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Timeline } from '@keysutra/timeline-schema';
import { dropSchedule, dropState, BUILD_BEATS, BURST_SEC } from './drops';

const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8')) as Timeline;
const FPS = 60;
const frame = (t: number) => Math.round(t * FPS);

describe('suspense and release (P4.3)', () => {
  it('automatic drop: the downbeat at or before the climax; build-up starts N beats earlier', () => {
    const [d] = dropSchedule(tl);
    const climax = tl.cues.find((c) => c.kind === 'climax')!;
    expect(d.source).toBe('auto');
    expect(tl.beats.find((b) => Math.abs(b.t - d.t) < 1e-6)?.beat).toBe(1);
    expect(d.t).toBeLessThanOrEqual(climax.t + 1e-6);
    const i = tl.beats.findIndex((b) => Math.abs(b.t - d.t) < 1e-6);
    expect(d.buildStart).toBeCloseTo(tl.beats[i - BUILD_BEATS].t, 6);
  });

  it('manual markers win and snap to the nearest downbeat', () => {
    const downs = tl.beats.filter((b) => b.beat === 1).map((b) => b.t);
    const drops = dropSchedule(tl, [downs[5] + 0.3, downs[12] - 0.2, downs[12] + 0.05]);
    expect(drops.map((d) => d.t)).toEqual([downs[5], downs[12]]);
    expect(drops.every((d) => d.source === 'marker')).toBe(true);
  });

  it('the build-up starts exactly N beats before the marker and the burst fires on the downbeat frame', () => {
    const downs = tl.beats.filter((b) => b.beat === 1).map((b) => b.t);
    const [d] = dropSchedule(tl, [downs[8]]);
    const buildFrame = Math.ceil(d.buildStart * FPS);
    const dropFrame = Math.ceil(d.t * FPS - 1e-9);
    // before the build-up: calm
    expect(dropState((buildFrame - 1) / FPS, [d]).build).toBe(0);
    // the build-up ramps up through the N beats
    expect(dropState((buildFrame + 1) / FPS, [d]).build).toBeGreaterThan(0);
    expect(dropState((dropFrame - 1) / FPS, [d]).build).toBeGreaterThan(0.95);
    expect(dropState((dropFrame - 1) / FPS, [d]).burst).toBe(0);
    // the first frame at or after the downbeat bursts at full strength
    const s = dropState(dropFrame / FPS, [d]);
    expect(s.burst).toBeGreaterThan(0.9);
    expect(s.build).toBe(0);
    expect(frame(d.t)).toBeGreaterThanOrEqual(dropFrame - 1);
    // and it is over after BURST_SEC
    expect(dropState(d.t + BURST_SEC + 0.01, [d]).burst).toBe(0);
  });

  it('no downbeats or no climax: no drops', () => {
    expect(dropSchedule({ ...tl, beats: [] })).toEqual([]);
    expect(dropSchedule({ ...tl, cues: tl.cues.filter((c) => c.kind !== 'climax') })).toEqual([]);
  });
});
