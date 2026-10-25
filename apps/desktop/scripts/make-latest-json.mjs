/**
 * The update feed (latest.json) for the signed updater: after `npm run build:release`, put this file
 * and the bundles it names on your update host (the URL in src-tauri/tauri.updater.conf.json).
 *   UPDATE_BASE_URL=https://downloads.example.com/keysutra  node scripts/make-latest-json.mjs
 * It reads the version from tauri.conf.json and the .sig files the build wrote next to each bundle.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const tauri = path.join(here, '..', 'src-tauri');
const conf = JSON.parse(readFileSync(path.join(tauri, 'tauri.conf.json'), 'utf8'));
const base = (process.env.UPDATE_BASE_URL ?? 'https://REPLACE_WITH_YOUR_UPDATE_HOST/keysutra').replace(/\/$/, '');
const bundle = path.join(tauri, 'target', 'release', 'bundle');

// platform key → [bundle folder, file pattern] (Tauri's updater platform names)
const kinds = {
  'windows-x86_64': ['nsis', /-setup\.exe$/],
  'darwin-aarch64': ['macos', /\.app\.tar\.gz$/],
  'darwin-x86_64': ['macos', /\.app\.tar\.gz$/],
  'linux-x86_64': ['appimage', /\.AppImage$/],
};
const platforms = {};
for (const [key, [dir, re]] of Object.entries(kinds)) {
  const d = path.join(bundle, dir);
  if (!existsSync(d)) continue;
  const file = readdirSync(d).find((f) => re.test(f) && existsSync(path.join(d, `${f}.sig`)));
  if (!file) continue;
  if (key.startsWith('darwin') && !file.includes(key.endsWith('aarch64') ? 'aarch64' : 'x64')) continue;
  platforms[key] = { signature: readFileSync(path.join(d, `${file}.sig`), 'utf8').trim(), url: `${base}/${encodeURIComponent(file)}` };
}
if (!Object.keys(platforms).length) {
  console.error('No signed bundles found: build with `npm run build:release` (needs TAURI_SIGNING_PRIVATE_KEY).');
  process.exit(1);
}
const feed = { version: conf.version, notes: process.env.RELEASE_NOTES ?? `KeySutra ${conf.version}`, pub_date: new Date().toISOString(), platforms };
const out = path.join(bundle, 'latest.json');
writeFileSync(out, JSON.stringify(feed, null, 2) + '\n');
console.log(`wrote ${out} (${Object.keys(platforms).join(', ')})`);
