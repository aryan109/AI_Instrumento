#!/usr/bin/env node
// Spike S3 CLI: node scripts/analyze-clicks.mjs recording.wav [--interval 250] [--out evidence/phase-0/s3-jitter.json]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { analyzeWav } from './click-analysis.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { interval: { type: 'string', default: '250' }, out: { type: 'string' } } });
if (!positionals[0]) {
  console.error('Usage: node scripts/analyze-clicks.mjs recording.wav [--interval 250] [--out file.json]');
  process.exit(1);
}
const result = { at: new Date().toISOString(), file: path.basename(positionals[0]), ...analyzeWav(readFileSync(positionals[0]), Number(values.interval)) };
console.log(JSON.stringify(result, null, 1));
console.log(result.pass ? `PASS: p95 ${result.p95Ms} ms < 3 ms` : `FAIL: p95 ${result.p95Ms} ms (target < 3 ms)`);
if (values.out) {
  mkdirSync(path.dirname(path.resolve(values.out)), { recursive: true });
  writeFileSync(path.resolve(values.out), JSON.stringify(result, null, 1) + '\n');
}
