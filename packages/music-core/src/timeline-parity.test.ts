/**
 * L1.4 parity: the on-device lesson builder (`buildPerformanceTimeline`) must produce the same
 * Performance Timeline as the Python analyzer for every fixture and both selections: same lead
 * part, same notes, phrases, beats, dynamics, camera, cues and seed.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { buildPerformanceTimeline } from './performance-timeline';

const DIR = path.resolve(__dirname, '../../../fixtures/midi');
const manifest = JSON.parse(readFileSync(path.join(DIR, 'manifest.json'), 'utf8')) as { name: string; file: string }[];

/** numbers within tol, everything else exact; returns the first difference as "path: a vs b" */
function diff(a: unknown, b: unknown, at: string, tol: number): string | null {
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isInteger(a) && Number.isInteger(b) && Math.abs(a) > 1000) return a === b ? null : `${at}: ${a} vs ${b}`;
    return Math.abs(a - b) <= tol ? null : `${at}: ${a} vs ${b}`;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${at}: length ${a.length} vs ${b.length}`;
    for (let i = 0; i < a.length; i++) {
      const d = diff(a[i], b[i], `${at}[${i}]`, tol);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object).sort();
    const kb = Object.keys(b as object).sort();
    if (ka.join() !== kb.join()) return `${at}: keys [${ka}] vs [${kb}]`;
    for (const k of ka) {
      const d = diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`, tol);
      if (d) return d;
    }
    return null;
  }
  return a === b ? null : `${at}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

describe('on-device timeline matches the Python analyzer', () => {
  for (const m of manifest) {
    const file = path.join(DIR, `${m.name}.timeline.json`);
    if (!existsSync(file)) continue; // malformed fixtures: covered by parity.test.ts
    const expected = JSON.parse(readFileSync(file, 'utf8')) as Record<'lead' | 'all', Record<string, unknown>>;
    for (const sel of ['lead', 'all'] as const) {
      it(`${m.name} (${sel})`, () => {
        const bytes = readFileSync(path.join(DIR, m.file));
        const exp = expected[sel];
        if (exp.error) {
          expect(() => buildPerformanceTimeline(bytes, m.file, sel)).toThrow();
          return;
        }
        const t0 = performance.now();
        const got = buildPerformanceTimeline(bytes, m.file, sel);
        const ms = performance.now() - t0;
        expect(ms, 'build time').toBeLessThan(m.name === 'long_12min' ? 5000 : 1000);
        // the lead choice first, so a failure names the real problem
        expect(got.parts.map((p) => [p.id, p.role, p.included])).toEqual((exp.parts as { id: string; role: string; included: boolean }[]).map((p) => [p.id, p.role, p.included]));
        const d = diff(JSON.parse(JSON.stringify(got)), exp, sel, 2e-4) ?? null;
        // camera/dynamics are smoothed sums: allow a slightly larger tolerance there
        if (d && /\.(camera|dynamics)\b/.test(d)) expect(diff(JSON.parse(JSON.stringify(got)), exp, sel, 2e-3)).toBeNull();
        else expect(d).toBeNull();
      });
    }
  }
});
