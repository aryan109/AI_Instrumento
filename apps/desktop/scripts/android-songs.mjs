/**
 * The Android app's pages with every finished song built in (tauri.android.conf.json runs this).
 * Copies the static build (apps/web/.next-static) to apps/web/.next-android and adds, from the hub
 * (npm run hub):
 *   songs/index.json              the list the Play page shows (bundled.ts)
 *   songs/<id>/video.mp4          the finished video
 *   songs/<id>/timeline.json      notes and sections for Learn and Practise
 * The desktop apps keep using .next-static, without songs.
 *
 * Adding songs = render them on the hub, raise "version" in src-tauri/tauri.android.conf.json and
 * build the app again (docs/setup/ANDROID.md).
 */
import { cpSync, existsSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const root = path.join(here, '..', '..', '..');
const web = path.join(root, 'apps', 'web');
const from = path.join(web, '.next-static');
const to = path.join(web, '.next-android');
const hub = path.join(root, 'hub');
const conf = JSON.parse(readFileSync(path.join(here, '..', 'src-tauri', 'tauri.android.conf.json'), 'utf8'));

if (!existsSync(path.join(from, 'play.html'))) throw new Error('No static build: run `npm run build:static -w @keysutra/web` first.');
const index = existsSync(path.join(hub, 'index.json')) ? JSON.parse(readFileSync(path.join(hub, 'index.json'), 'utf8')) : null;
if (!index) throw new Error('No songs: start the hub (npm run hub) and let it finish rendering first.');

const ready = index.songs.filter((s) => s.state === 'ready');
const notReady = index.songs.filter((s) => s.state !== 'ready');
if (notReady.length) throw new Error(`Still rendering or failed on the hub: ${notReady.map((s) => `${s.title} (${s.state})`).join(', ')}. Wait for them, or remove them from hub/songs.`);
if (!ready.length) throw new Error('The hub has no finished songs yet.');

rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
const songs = [];
for (const s of ready) {
  const src = path.join(hub, 'renders', s.id);
  const dst = path.join(to, 'songs', s.id);
  mkdirSync(dst, { recursive: true });
  for (const f of ['video.mp4', 'timeline.json']) cpSync(path.join(src, f), path.join(dst, f));
  songs.push({ id: s.id, title: s.title, duration: s.duration, bytes: statSync(path.join(dst, 'video.mp4')).size });
}
const p = index.preset;
const preset = [p.res, p.fps, p.aspect, p.view, p.theme, p.labels, p.framing].filter(Boolean).join('-');
writeFileSync(path.join(to, 'songs', 'index.json'), JSON.stringify({ version: conf.version, builtAt: new Date().toISOString(), preset, songs }, null, 1));

const mb = Math.round(songs.reduce((n, s) => n + s.bytes, 0) / 1e6);
console.log(`android pages: ${songs.length} songs built in (${mb} MB, ${preset}), app version ${conf.version}`);
for (const s of songs) console.log(`  ${s.title}  ${Math.round(s.duration)} s  ${Math.round(s.bytes / 1e6)} MB`);
if (p.res !== '1080p') console.log('  note: these videos are 720p; for a large tablet render them at 1080p (npm run hub -- --res 1080p)');
