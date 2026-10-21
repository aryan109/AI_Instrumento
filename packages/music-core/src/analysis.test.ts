import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseSmf, smfToSeconds } from './smf-parser';
import { analyseNotes, estimateKey, pitchClassHistogram, densityEnergy, meterInfo } from './analysis';

const EVAL = path.resolve(__dirname, '../../../fixtures/eval');
const labels = JSON.parse(readFileSync(path.join(EVAL, 'labels.json'), 'utf8')) as Record<string, { kind: string; key?: { tonicPc: number; mode: string } }>;
const notesOf = (file: string) => {
  const t = smfToSeconds(parseSmf(readFileSync(file)));
  return { notes: t.tracks.flatMap((tr) => tr.notes.map((n) => ({ pitch: n.pitch, start: n.start, end: n.end, velocity: n.velocity }))), ts: t.timeSignatures };
};

describe('on-device analysis (P5.1)', () => {
  it('key: top-1 correct on ≥ 80 % of the labelled tonal set; results reported with confidence', () => {
    const rows: { name: string; want: string; got: string; ok: boolean; confidence: number; inTop2: boolean }[] = [];
    for (const [name, lab] of Object.entries(labels)) {
      if (lab.kind !== 'tonal' || !lab.key) continue;
      const k = estimateKey(notesOf(path.join(EVAL, `${name}.mid`)).notes);
      const ok = k.best.tonicPc === lab.key.tonicPc && k.best.mode === lab.key.mode;
      const inTop2 = k.candidates.slice(0, 2).some((c) => c.tonicPc === lab.key!.tonicPc && c.mode === lab.key!.mode);
      rows.push({ name, want: `${lab.key.tonicPc} ${lab.key.mode}`, got: k.best.name, ok, confidence: k.confidence, inTop2 });
    }
    const acc = rows.filter((r) => r.ok).length / rows.length;
    const top2 = rows.filter((r) => r.inTop2).length / rows.length;
    mkdirSync(path.resolve(__dirname, '../../../evidence/phase-P5'), { recursive: true });
    writeFileSync(path.resolve(__dirname, '../../../evidence/phase-P5/key-eval.json'), JSON.stringify({ at: new Date().toISOString(), n: rows.length, top1: acc, top2, rows }, null, 1) + '\n');
    expect(rows.length).toBe(32);
    expect(acc).toBeGreaterThanOrEqual(0.8);
    // wrong calls are less confident than right ones on average
    const conf = (ok: boolean) => rows.filter((r) => r.ok === ok).reduce((a, r) => a + r.confidence, 0) / Math.max(1, rows.filter((r) => r.ok === ok).length);
    if (rows.some((r) => !r.ok)) expect(conf(false)).toBeLessThan(conf(true));
  });

  it('Jan Gan Man: D♭ (C♯) major, as the file says', () => {
    const { notes } = notesOf(path.resolve(__dirname, '../../../fixtures/midi/jan_gan_man_lead.mid'));
    const k = estimateKey(notes);
    expect(k.best.tonicPc).toBe(1);
    expect(k.best.mode).toBe('major');
    expect(k.best.name).toBe('Db major');
  });

  it('histogram sums to 1; meter flags a missing time signature; curves follow the notes', () => {
    const notes = [0, 1, 2, 3].map((i) => ({ pitch: 60 + i * 2, start: i * 0.5, end: i * 0.5 + 0.4, velocity: 100 }));
    expect(pitchClassHistogram(notes).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(meterInfo([], false)).toMatchObject({ numerator: 4, fromFile: false });
    expect(meterInfo([{ numerator: 3, denominator: 4 }], true)).toMatchObject({ numerator: 3, fromFile: true });
    const dense = [...notes, ...Array.from({ length: 20 }, (_, i) => ({ pitch: 70, start: 10 + i * 0.1, end: 10 + i * 0.1 + 0.05, velocity: 120 }))];
    const c = densityEnergy(dense, 0.5);
    const at = (t: number) => c.energy[Math.round((t - c.t0) / c.dt)];
    expect(at(11)).toBeGreaterThan(at(1));
    expect(Math.max(...c.energy)).toBe(1);
    const a = analyseNotes(notes);
    expect(a.key.candidates).toHaveLength(4);
    expect(a.key.confidence).toBeGreaterThanOrEqual(0);
    expect(a.key.confidence).toBeLessThanOrEqual(1);
  });
});
