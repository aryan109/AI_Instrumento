import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ARRANGE_PPQ, ARRANGE_STYLES, RANGES, GM_DRUMS, arrange, exportArrangement, scaleVelocity, tempoMap, transposePart, type ArrangeInput, type ArrangeStyle } from './arrange';
import { parseSmf, smfToSeconds } from './smf-parser';

const labels = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/eval/labels.json'), 'utf8')) as Record<
  string,
  { kind: string; meter?: [number, number]; bars?: { bar: number; root: number; quality: 'maj' | 'min' }[]; sections?: { label: string; startBar: number; endBar: number }[] }
>;
const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8'));

const input = (name: string, style: ArrangeStyle, seed = 7): ArrangeInput => {
  const l = labels[name];
  return { bars: l.bars!.map((b) => ({ bar: b.bar, chord: { root: b.root, quality: b.quality } })), meter: l.meter!, sections: l.sections, style, seed };
};
const STYLES = Object.keys(ARRANGE_STYLES) as ArrangeStyle[];
const SONGS = ['tonal_00', 'tonal_02', 'tonal_04', 'tonal_09']; // tonal_04 and tonal_09 are in 3/4

describe('arrangement suggestions (C6.3)', () => {
  it('every generated part is labelled a suggestion with provenance "generated"', () => {
    for (const style of STYLES)
      for (const p of arrange(input('tonal_00', style))) {
        expect(p.provenance).toBe('generated');
        expect(p.name.startsWith('Suggestion:')).toBe(true);
        expect(p.notes.length).toBeGreaterThan(0);
      }
  });

  it('generated parts stay within their instrument ranges', () => {
    for (const song of SONGS)
      for (const style of STYLES)
        for (const p of arrange(input(song, style))) {
          if (p.kind === 'drums') continue;
          const [lo, hi] = RANGES[p.kind];
          for (const n of p.notes) {
            expect(n.pitch, `${song} ${style} ${p.kind}`).toBeGreaterThanOrEqual(lo);
            expect(n.pitch, `${song} ${style} ${p.kind}`).toBeLessThanOrEqual(hi);
            expect(n.velocity).toBeGreaterThan(0);
            expect(n.velocity).toBeLessThanOrEqual(127);
          }
        }
  });

  it('drums follow the metre and sit on the beat grid (16ths), a kick on every downbeat', () => {
    for (const song of SONGS)
      for (const style of ['ballad', 'pop', 'rock'] as ArrangeStyle[]) {
        const i = input(song, style);
        const [num] = i.meter;
        const barTicks = num * ARRANGE_PPQ;
        const d = arrange(i).find((p) => p.kind === 'drums')!;
        expect(d.channel).toBe(9);
        for (const n of d.notes) expect(n.tick % (ARRANGE_PPQ / 4), `${song} ${style} tick ${n.tick}`).toBe(0);
        const lastBar = i.bars[i.bars.length - 1].bar;
        expect(Math.max(...d.notes.map((n) => n.tick))).toBeLessThan(lastBar * barTicks);
        for (const b of i.bars) expect(d.notes.some((n) => n.tick === (b.bar - 1) * barTicks && n.pitch === GM_DRUMS.kick), `${song} ${style} bar ${b.bar}`).toBe(true);
        // 3/4: nothing on a fourth beat, the backbeat on beat 3
        if (num === 3) {
          const beatOf = (t: number) => Math.floor((t % barTicks) / ARRANGE_PPQ);
          expect(d.notes.every((n) => beatOf(n.tick) < 3)).toBe(true);
        }
      }
  });

  it('determinism: the same seed gives the same arrangement; another seed only varies the feel', () => {
    for (const style of STYLES) {
      expect(arrange(input('tonal_02', style, 42))).toEqual(arrange(input('tonal_02', style, 42)));
      const a = arrange(input('tonal_02', style, 1));
      const b = arrange(input('tonal_02', style, 2));
      // the same parts and rhythm, only the humanised feel (velocities, some finger choices) moves
      expect(a.map((p) => [p.kind, p.notes.length])).toEqual(b.map((p) => [p.kind, p.notes.length]));
      expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    }
  });

  it('section starts bring a crash (pop, rock); later sections play louder', () => {
    const i = input('tonal_00', 'pop'); // AABA
    const d = arrange(i).find((p) => p.kind === 'drums')!;
    for (const s of i.sections!) expect(d.notes.some((n) => n.pitch === GM_DRUMS.crash && n.tick === (s.startBar - 1) * 4 * ARRANGE_PPQ)).toBe(true);
    const g = arrange(i).find((p) => p.kind === 'guitar')!;
    const meanVel = (bar: number) => {
      const xs = g.notes.filter((n) => Math.floor(n.tick / (4 * ARRANGE_PPQ)) + 1 === bar).map((n) => n.velocity);
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    expect(meanVel(26)).toBeGreaterThan(meanVel(2)); // last A > first A
  });

  it('edits keep parts playable: transpose never leaves the range, velocity scaling clamps', () => {
    const [g] = arrange(input('tonal_00', 'pop'));
    const up = transposePart(g, 12);
    const [lo, hi] = RANGES.guitar;
    expect(up.notes.every((n) => n.pitch >= lo && n.pitch <= hi)).toBe(true);
    expect(transposePart(g, 48)).toBe(g); // refused: out of range
    expect(scaleVelocity(g, 5).notes.every((n) => n.velocity <= 127)).toBe(true);
  });

  it('exported MIDI re-imports with identical notes, and the melody stays in time with the original', () => {
    const bars = Array.from({ length: 36 }, (_, k) => ({ bar: k + 1, chord: k < 8 ? null : { root: [1, 6, 8, 1][k % 4], quality: 'maj' as const } }));
    const parts = arrange({ bars, meter: [4, 4], style: 'pop', seed: 3 });
    const bytes = exportArrangement(tl, parts);
    const parsed = parseSmf(bytes);
    expect(parsed.format).toBe(1);
    expect(parsed.ticksPerBeat).toBe(ARRANGE_PPQ);
    const byName = new Map(parsed.tracks.map((t) => [t.name, t]));
    for (const p of parts) {
      const t = byName.get(p.name)!;
      expect(t, p.name).toBeDefined();
      const got = t.notes.map((n) => [n.startTick, n.endTick - n.startTick, n.pitch, n.velocity, n.channel]).sort((a, b) => a[0] - b[0] || a[2] - b[2]);
      const want = p.notes.map((n) => [n.tick, n.dur, n.pitch, n.velocity, p.channel]).sort((a, b) => a[0] - b[0] || a[2] - b[2]);
      expect(got).toEqual(want);
    }
    // the melody track lands where the original notes sound (tempo map carried over)
    const timed = smfToSeconds(parsed);
    const melody = timed.tracks.find((t) => t.name === 'Melody')!.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    const orig = [...tl.notes].sort((a: { start: number; pitch: number }, b: { start: number; pitch: number }) => a.start - b.start || a.pitch - b.pitch);
    expect(melody).toHaveLength(orig.length);
    melody.forEach((n, k) => {
      expect(n.pitch).toBe(orig[k].pitch);
      expect(Math.abs(n.start - orig[k].start)).toBeLessThan(0.003);
    });
    expect(tempoMap(tl)[0].tick).toBe(0);
  });
});
