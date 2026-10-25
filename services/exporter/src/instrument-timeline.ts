/**
 * The timeline for a guitar or drum video (plan C6.6): the same music-core builder the app uses,
 * run in Node by export.mjs (bundled with esbuild).
 *
 *   node instrument-timeline.mjs <song.mid> <guitar|drums> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { instrumentTimeline } from '@keysutra/music-core';

const [file, instrument, out] = process.argv.slice(2);
if (!file || (instrument !== 'guitar' && instrument !== 'drums') || !out) {
  console.error('usage: instrument-timeline <song.mid> <guitar|drums> <out.json>');
  process.exit(2);
}
const tl = instrumentTimeline(new Uint8Array(readFileSync(file)), path.basename(file), instrument);
writeFileSync(out, JSON.stringify(tl));
console.log(`${instrument}: ${tl.notes.length} notes`);
