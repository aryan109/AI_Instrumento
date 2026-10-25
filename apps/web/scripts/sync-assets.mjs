/**
 * Copy the example songs (repo /examples) into public/examples with an index, so the app lists and
 * opens them without the analyzer (and offline in the desktop / mobile apps). Runs before dev and
 * every build; the copies are not committed.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const src = path.resolve(here, '..', '..', '..', 'examples');
const out = path.resolve(here, '..', 'public', 'examples');
if (existsSync(out)) rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const names = existsSync(src) ? readdirSync(src).filter((f) => /\.midi?$/i.test(f)).sort() : [];
for (const n of names) copyFileSync(path.join(src, n), path.join(out, n));
writeFileSync(path.join(out, 'index.json'), JSON.stringify(names.map((name) => ({ name })), null, 1) + '\n');
console.log(`examples: ${names.length} copied to public/examples`);
