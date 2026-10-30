#!/usr/bin/env node
/**
 * Run this computer as the hub: it renders every song's video once (GPU), stores it, and serves the
 * app on the local network, so phones and laptops open http://<this computer>:3000/play and only
 * play the stored videos back.
 *
 *   npm run hub                    build the app (if needed), start everything, render new songs
 *   npm run hub -- --no-build      reuse the last build
 *   npm run hub -- --res 1080p --fps 60    a different video size (renders every song again)
 *
 * Songs: examples/ and hub/songs/ (the Play page's "Add a song" puts files there). Ctrl+C stops it.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEFAULT_PRESET, RenderQueue } from './hub/queue.mjs';
import { makeRenderer } from './hub/render.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'apps', 'web');
const DIST = '.next-hub';

const { values: opt } = parseArgs({
  options: {
    port: { type: 'string', default: '3000' },
    res: { type: 'string', default: DEFAULT_PRESET.res },
    fps: { type: 'string', default: String(DEFAULT_PRESET.fps) },
    'no-build': { type: 'boolean', default: false },
    'no-render': { type: 'boolean', default: false },
    'no-analyzer': { type: 'boolean', default: false },
  },
});
if (!['720p', '1080p'].includes(opt.res)) throw new Error('--res must be 720p or 1080p');
if (!['30', '60'].includes(opt.fps)) throw new Error('--fps must be 30 or 60');

const HUB = path.join(ROOT, 'hub');
mkdirSync(path.join(HUB, 'songs'), { recursive: true });
const children = [];
const log = (who, msg) => console.log(`[${who}] ${msg}`);

function start(name, cmd, args, opts = {}) {
  const p = spawn(cmd, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', windowsHide: true, ...opts });
  for (const s of [p.stdout, p.stderr]) s.on('data', (b) => b.toString().split(/\r?\n/).filter(Boolean).forEach((l) => log(name, l)));
  p.on('exit', (code) => log(name, `stopped (${code})`));
  children.push(p);
  return p;
}

function runOnce(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', ...opts });
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} exited ${code}`))));
  });
}

function newestMtime(dir) {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs);
  }
  return t;
}

/** the build is current when it is newer than every source file of the app and its packages */
function buildIsCurrent() {
  const marker = path.join(WEB, DIST, 'BUILD_ID');
  if (!existsSync(marker)) return false;
  const built = statSync(marker).mtimeMs;
  return [path.join(WEB, 'src'), path.join(ROOT, 'packages')].every((d) => newestMtime(d) < built);
}

function lanAddresses() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      if (/vEthernet|WSL|VirtualBox|VMware|Hyper-V/i.test(name)) continue;
      out.push({ name, address: a.address });
    }
  }
  return out;
}

const env = { ...process.env, NEXT_DIST_DIR: DIST, KEYSUTRA_HUB_DIR: HUB };

if (!opt['no-build'] && !buildIsCurrent()) {
  log('hub', 'building the app (a few minutes the first time)');
  await runOnce('npm', ['run', 'build', '-w', '@keysutra/web'], { env });
} else if (!existsSync(path.join(WEB, DIST, 'BUILD_ID'))) {
  throw new Error('no build yet: run without --no-build once');
}

if (!opt['no-analyzer']) start('analyzer', 'uv', ['run', '--project', 'services/analyzer', 'uvicorn', 'analyzer.main:app', '--host', '127.0.0.1', '--port', '8000']);
start('web', 'npx', ['next', 'start', '-H', '0.0.0.0', '-p', opt.port], { cwd: WEB, env });

console.log('\nOpen on a phone, tablet or laptop on the same network:');
for (const a of lanAddresses()) console.log(`  http://${a.address}:${opt.port}/play   (${a.name})`);
console.log(`On this computer: http://localhost:${opt.port}/play\n`);

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (process.platform === 'win32' && c.pid) spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGTERM');
  }
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

if (!opt['no-render']) {
  const preset = { ...DEFAULT_PRESET, res: opt.res, fps: Number(opt.fps) };
  const queue = new RenderQueue({ hubDir: HUB, songDirs: [path.join(ROOT, 'examples'), path.join(HUB, 'songs')], render: makeRenderer({ root: ROOT, preset }), preset, log: (m) => log('render', m) });
  while (!stopping) {
    const did = await queue.tick().catch((e) => {
      log('render', `error: ${e.message}`);
      return null;
    });
    if (did === null) await new Promise((r) => setTimeout(r, 5000));
  }
}
