#!/usr/bin/env node
/**
 * Stress and determinism suite (plan P4.8), run on the reference machine after every engine change:
 *
 *   npm run test:perf            compare with tests/perf/baseline.json (fails on > 15 % slower)
 *   npm run test:perf -- --update   record a new baseline (after an intentional change)
 *   npm run test:perf -- --quick    skip the export-speed table
 *
 * 1. frame-time benchmark on the S4 dense file (2,000 notes, 30 notes/s, 10-note chords) in every
 *    view and both modes, plus a pack and 4K
 * 2. full-length determinism: every frame of two songs hashed, twice; the digests must match
 * 3. export speed per resolution and view (real encodes of 10 s) → evidence/phase-P4/render-benchmarks.md
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const EXPORT = path.join(ROOT, 'services', 'exporter', 'src', 'export.mjs');
const BASELINE = path.join(ROOT, 'tests', 'perf', 'baseline.json');
const REPORT = path.join(ROOT, 'evidence', 'phase-P4', 'render-benchmarks.md');
const DENSE = path.join(ROOT, 'fixtures', 'midi', 'dense_bench_2000.mid');
const JGM = path.join(ROOT, 'examples', 'jan gan man_piano_lead.mid');
const update = process.argv.includes('--update');
const quick = process.argv.includes('--quick');
const MAX_REGRESSION = 0.15;

const run = (args) => execFileSync(process.execPath, [EXPORT, ...args], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

// ---------------------------------------------------------------- 1. frame-time benchmark
const BENCH = [
  ['dense classic learning 1080p', DENSE, ['--selection', 'all', '--view', 'classic']],
  ['dense runway learning 1080p', DENSE, ['--selection', 'all', '--view', 'runway']],
  ['dense topdown learning 1080p', DENSE, ['--selection', 'all', '--view', 'topdown']],
  ['dense cinematic learning 1080p', DENSE, ['--selection', 'all', '--view', 'cinematic']],
  ['dense runway performance 1080p', DENSE, ['--selection', 'all', '--view', 'runway', '--mode', 'performance']],
  ['dense runway festival-pack 1080p', DENSE, ['--selection', 'all', '--view', 'runway', '--pack', 'festival']],
  ['dense runway monsoon-pack 1080p', DENSE, ['--selection', 'all', '--view', 'runway', '--pack', 'monsoon']],
  ['jan-gan-man classic learning 4k', JGM, ['--view', 'classic', '--res', '4k']],
];
const tmp = path.join(ROOT, '.cache', 'perf');
mkdirSync(tmp, { recursive: true });
const results = {};
let gpu = '';
for (const [name, file, extra] of BENCH) {
  const out = path.join(tmp, 'bench.jsonl');
  rmSync(out, { force: true });
  run(['--file', file, '--res', '1080p', '--key-labels', 'western', '--labels', 'western', ...extra, '--bench', '10', '--bench-out', out]);
  const r = JSON.parse(readFileSync(out, 'utf8').trim().split('\n').pop());
  results[name] = { avgMs: r.avgMs, p99Ms: r.p99Ms, avgFps: r.avgFps, low1Fps: r.low1Fps };
  gpu = r.gpu;
  console.log(`${name.padEnd(36)} ${r.avgMs.toFixed(2)} ms avg · ${r.p99Ms.toFixed(2)} ms p99 · ${r.avgFps} fps (1% low ${r.low1Fps})`);
}

let failed = false;
if (update || !existsSync(BASELINE)) {
  mkdirSync(path.dirname(BASELINE), { recursive: true });
  writeFileSync(BASELINE, JSON.stringify({ recordedAt: new Date().toISOString(), gpu, maxRegression: MAX_REGRESSION, cases: results }, null, 1) + '\n');
  console.log(`baseline recorded → ${path.relative(ROOT, BASELINE)}`);
} else {
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  if (base.gpu !== gpu) console.warn(`! baseline GPU "${base.gpu}" ≠ this GPU "${gpu}": timings are not comparable`);
  for (const [name, r] of Object.entries(results)) {
    const b = base.cases[name];
    if (!b) continue;
    const change = r.avgMs / b.avgMs - 1;
    const bad = change > MAX_REGRESSION;
    if (bad) failed = true;
    console.log(`${bad ? 'FAIL' : 'ok  '} ${name.padEnd(36)} ${(change * 100).toFixed(1)} % vs baseline ${b.avgMs} ms`);
  }
}

// ---------------------------------------------------------------- 2. full-length determinism
const HASH = [
  ['jan-gan-man classic learning (full song, 720p30)', JGM, ['--view', 'classic']],
  ['jan-gan-man runway cosmic-piano pack (full song, 720p30)', JGM, ['--view', 'runway', '--pack', 'cosmic-piano']],
];
const hashes = {};
for (const [name, file, extra] of HASH) {
  const digest = () => {
    const out = run(['--file', file, '--res', '720p', '--fps', '30', '--key-labels', 'western', ...extra, '--hash']);
    return JSON.parse(out.split('\n').find((l) => l.startsWith('HASH ')).slice(5));
  };
  const a = digest();
  const b = digest();
  hashes[name] = { frames: a.frames, a: a.digest, b: b.digest };
  const same = a.digest === b.digest && a.frames === b.frames;
  if (!same) failed = true;
  console.log(`${same ? 'ok  ' : 'FAIL'} ${name}: ${a.frames} frames, ${a.digest} / ${b.digest}`);
}

// ---------------------------------------------------------------- 3. export speed (P4 gate evidence)
const speed = [];
if (!quick) {
  for (const res of ['720p', '1080p', '4k']) {
    for (const view of ['classic', 'cinematic']) {
      for (const mode of ['learning', 'performance']) {
        const outFile = path.join(tmp, `speed_${res}_${view}_${mode}.mp4`);
        const t0 = Date.now();
        run(['--file', JGM, '--res', res, '--fps', '60', '--view', view, '--mode', mode, '--key-labels', 'western', '--seconds', '10', '--out', outFile]);
        const sec = (Date.now() - t0) / 1000;
        speed.push({ res, view, mode, wallSec: +sec.toFixed(1), realtime: +(10 / sec).toFixed(2), mb: +(statSync(outFile).size / 1e6).toFixed(1) });
        console.log(`export ${res} ${view} ${mode}: 10 s of video in ${sec.toFixed(1)} s (${(10 / sec).toFixed(2)}× real time)`);
      }
    }
  }
}

mkdirSync(path.dirname(REPORT), { recursive: true });
const md = [
  '# Render benchmarks (plan P4.8 / P4 gate)',
  '',
  `Recorded ${new Date().toISOString()} on **${gpu}** by \`npm run test:perf\`. Raw baseline: [\`tests/perf/baseline.json\`](../../tests/perf/baseline.json).`,
  '',
  '## Frame time (10 s of the densest passage, GPU-finished frames)',
  '',
  '| Case | avg ms | p99 ms | avg fps | 1 % low fps |',
  '|---|---|---|---|---|',
  ...Object.entries(results).map(([n, r]) => `| ${n} | ${r.avgMs} | ${r.p99Ms} | ${r.avgFps} | ${r.low1Fps} |`),
  '',
  '## Full-length determinism (every frame hashed, two runs)',
  '',
  '| Render | frames | run A | run B |',
  '|---|---|---|---|',
  ...Object.entries(hashes).map(([n, h]) => `| ${n} | ${h.frames} | \`${h.a}\` | \`${h.b}\` |`),
  '',
  ...(speed.length
    ? ['## Export speed (Jan Gan Man, first 10 s at 60 fps, encode + mux included)', '', '| Resolution | View | Mode | wall s | × real time | MB |', '|---|---|---|---|---|---|', ...speed.map((s) => `| ${s.res} | ${s.view} | ${s.mode} | ${s.wallSec} | ${s.realtime} | ${s.mb} |`)]
    : []),
  '',
].join('\n');
if (!quick) writeFileSync(REPORT, md);
console.log(failed ? '\nPERF/DETERMINISM CHECK FAILED' : '\nall perf and determinism checks passed');
process.exit(failed ? 1 : 0);
