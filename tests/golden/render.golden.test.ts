/**
 * Golden-frame + determinism suite (plan F0.1 / spike S9).
 *
 * Renders real frames through the offline exporter (headless Chrome + WebGL), then checks:
 *   1. determinism: the same frame rendered in two separate runs is byte-identical (SHA-256)
 *   2. regression: each frame matches its committed baseline within a small pixelmatch tolerance
 *
 * GPU-dependent: baselines are recorded on the reference machine (see BASELINE_GPU) and this suite is
 * NOT part of `npm run test:unit` or CI (CI uses software WebGL, whose output differs). Run locally:
 *   npm run test:golden                      # compare against baselines
 *   UPDATE_GOLDEN=1 npm run test:golden      # re-record baselines after an intentional visual change
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const ROOT = path.resolve(__dirname, '..', '..');
const BASELINES = path.join(ROOT, 'tests', 'golden', 'baselines');
const WORK = path.join(ROOT, '.cache', 'golden');
const MIDI = path.join(ROOT, 'examples', 'jan gan man_piano_lead.mid');
/** reference renderer the baselines were recorded on */
export const BASELINE_GPU = 'AMD Radeon RX 6700 XT (ANGLE D3D11)';
/** stills taken during the intro title card (video-relative time < firstNote − trimStart = 3.5 s) */
const TITLE_FRAMES = /_(?:[0-2](?:\.\d+)?|3(?:\.[0-4]\d*)?)s\.png$/;
/** fraction of pixels allowed to differ from the baseline (antialiasing / driver noise) */
const MAX_DIFF_RATIO = 0.002;

interface Case {
  view: string;
  theme: string;
  aspect: string;
  times: string;
  /** learning-overlay QA demo (canned key presses) */
  overlay?: 'practise' | 'test';
}
const CASES: Case[] = [
  { view: 'classic', theme: 'aurora', aspect: '16:9', times: '1.6,9.3' },
  { view: 'runway', theme: 'royal-gold', aspect: '16:9', times: '9.3' },
  { view: 'topdown', theme: 'tiranga', aspect: '9:16', times: '9.3' },
  { view: 'cinematic', theme: 'synthwave', aspect: '16:9', times: '12' },
  { view: 'classic', theme: 'aurora', aspect: '16:9', times: '6', overlay: 'practise' },
  { view: 'runway', theme: 'aurora', aspect: '16:9', times: '6', overlay: 'test' },
];

function render(c: Case, outDir: string): string[] {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  execFileSync(
    process.execPath,
    [
      path.join(ROOT, 'services', 'exporter', 'src', 'export.mjs'),
      '--file', MIDI,
      '--res', '720p',
      '--view', c.view,
      '--theme', c.theme,
      '--aspect', c.aspect,
      '--key-labels', 'western',
      '--still', c.times,
      '--still-dir', outDir,
      ...(c.overlay ? ['--overlay-demo', c.overlay] : []),
    ],
    { cwd: ROOT, stdio: 'pipe', timeout: 240_000 },
  );
  return readdirSync(outDir).filter((f) => f.endsWith('.png')).sort();
}

const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

describe('golden frames (reference GPU only)', () => {
  const runs: { c: Case; a: string; b: string; files: string[] }[] = [];

  beforeAll(() => {
    for (const c of CASES) {
      const key = `${c.view}_${c.theme}_${c.aspect.replace(':', 'x')}${c.overlay ? '_' + c.overlay : ''}`;
      const a = path.join(WORK, `${key}_a`);
      const b = path.join(WORK, `${key}_b`);
      const files = render(c, a);
      render(c, b);
      runs.push({ c, a, b, files });
    }
  }, 900_000);

  it('renders every requested frame', () => {
    for (const r of runs) expect(r.files.length).toBe(r.c.times.split(',').length);
  });

  it('is deterministic: two independent runs give byte-identical frames', () => {
    for (const r of runs) {
      for (const f of r.files) {
        if (TITLE_FRAMES.test(f)) continue; // see next test
        expect(sha(path.join(r.b, f)), f).toBe(sha(path.join(r.a, f)));
      }
    }
  });

  // KNOWN ISSUE KI-001 (docs/known-issues.md): frames showing the intro title card are not quite
  // byte-identical between runs (measured: 2 px of 921,600 differ by 1/255). The title text is drawn
  // into a 2D canvas and GPU-rasterised, which is not bit-stable. Held to a near-identical bound until fixed.
  it('title-card frames are near-identical between runs (KI-001)', () => {
    for (const r of runs) {
      for (const f of r.files.filter((x) => TITLE_FRAMES.test(x))) {
        const a = PNG.sync.read(readFileSync(path.join(r.a, f)));
        const b = PNG.sync.read(readFileSync(path.join(r.b, f)));
        let maxDelta = 0;
        for (let i = 0; i < a.data.length; i++) maxDelta = Math.max(maxDelta, Math.abs(a.data[i] - b.data[i]));
        const differing = pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold: 0 });
        expect(maxDelta, `${f} max channel delta`).toBeLessThanOrEqual(2);
        expect(differing, `${f} differing pixels`).toBeLessThanOrEqual(50);
      }
    }
  });

  it('matches committed baselines', () => {
    mkdirSync(BASELINES, { recursive: true });
    for (const r of runs) {
      for (const f of r.files) {
        const actualPath = path.join(r.a, f);
        const basePath = path.join(BASELINES, f);
        if (process.env.UPDATE_GOLDEN || !existsSync(basePath)) {
          copyFileSync(actualPath, basePath);
          continue;
        }
        const actual = PNG.sync.read(readFileSync(actualPath));
        const base = PNG.sync.read(readFileSync(basePath));
        expect([actual.width, actual.height], f).toEqual([base.width, base.height]);
        const diff = pixelmatch(actual.data, base.data, undefined, actual.width, actual.height, { threshold: 0.1 });
        expect(diff / (actual.width * actual.height), `${f}: ${diff} px differ`).toBeLessThanOrEqual(MAX_DIFF_RATIO);
      }
    }
  });
});
