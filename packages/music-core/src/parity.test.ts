/**
 * TS ↔ Python parser parity over the fixture corpus (plan L1.2 / L1.3). `fixtures/midi/generate.py`
 * builds the files and records the Python analyzer's output; the TypeScript parser must agree on
 * every note (pitch, channel, velocity) and every time (start, key-up, sounding end) within 1 ms.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseSmf, SmfParseError, smfToSeconds } from './smf-parser';

const DIR = path.resolve(__dirname, '../../../fixtures/midi');
const manifest = JSON.parse(readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as { name: string; file: string; error?: string }[];

type Expected = {
  error?: string;
  ticksPerBeat: number;
  tempo: [number, number][];
  timeSignatures: [number, number, number][];
  key: string | null;
  durationSec: number;
  noteCount: number;
  tracks: { index: number; name: string; channels: number[]; program: number | null; notes: [number, number, number, number, number, number][] }[];
};

const MS = 1e-3;

describe('fixture corpus', () => {
  it('covers the cases the plan asks for', () => {
    const names = manifest.map((m) => m.name);
    for (const must of ['type0_scale', 'tempo_ramp', 'tempo_change_mid_song', 'timesig_44_34_68', 'pickup_bar', 'sustain_pedal', 'overlap_same_pitch', 'dense_chords', 'two_hands_one_track', 'two_hands_two_tracks', 'drums_only', 'malformed_truncated', 'long_12min', 'fast_16ths_160', 'jan_gan_man_lead', 'jan_gan_man_full'])
      expect(names).toContain(must);
    expect(names.length).toBeGreaterThanOrEqual(15);
    expect(readdirSync(DIR).filter((f) => f.endsWith('.mid')).length).toBe(manifest.length);
  });
});

describe('TS parser matches the Python analyzer', () => {
  for (const m of manifest) {
    it(m.name, () => {
      const bytes = readFileSync(path.join(DIR, m.file));
      const exp = JSON.parse(readFileSync(path.join(DIR, `${m.name}.expected.json`), 'utf8')) as Expected;
      if (exp.error) {
        expect(() => parseSmf(bytes)).toThrow(SmfParseError);
        return;
      }
      const t0 = performance.now();
      const smf = parseSmf(bytes);
      const timed = smfToSeconds(smf);
      const ms = performance.now() - t0;
      // budget: < 200 ms for typical files, < 2 s for the 12-minute file (desktop)
      expect(ms).toBeLessThan(m.name === 'long_12min' ? 2000 : 200);

      expect(smf.ticksPerBeat).toBe(exp.ticksPerBeat);
      expect(timed.noteCount).toBe(exp.noteCount);
      expect(timed.durationSec).toBeCloseTo(exp.durationSec, 3);
      expect(timed.timeSignatures.map((t) => [t.numerator, t.denominator])).toEqual(exp.timeSignatures.map(([, n, d]) => [n, d]));
      timed.timeSignatures.forEach((t, i) => expect(Math.abs(t.sec - exp.timeSignatures[i][0])).toBeLessThan(MS));
      expect(timed.key ?? null).toBe(exp.key);
      expect(timed.tracks.length).toBe(exp.tracks.length);
      timed.tracks.forEach((tr, i) => {
        const et = exp.tracks[i];
        expect(tr.name, `track ${i} name`).toBe(et.name);
        expect([...tr.channels].sort((a, b) => a - b), `track ${i} channels`).toEqual(et.channels);
        expect(tr.program).toBe(et.program);
        expect(tr.notes.length, `track ${i} notes`).toBe(et.notes.length);
        tr.notes.forEach((n, k) => {
          const [pitch, start, keyUp, end, vel, ch] = et.notes[k];
          const where = `track ${i} note ${k}`;
          expect([n.pitch, n.velocity, n.channel], where).toEqual([pitch, vel, ch]);
          expect(Math.abs(n.start - start), `${where} start`).toBeLessThan(MS);
          expect(Math.abs(n.keyUp - keyUp), `${where} keyUp`).toBeLessThan(MS);
          expect(Math.abs(n.end - end), `${where} end`).toBeLessThan(MS);
        });
      });
    });
  }
});
