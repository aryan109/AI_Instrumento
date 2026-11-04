#!/usr/bin/env node
/**
 * Deterministic offline exporter.
 *
 *   MIDI ──analyzer-cli──▶ timeline.json ──headless Chrome (engine.render(f/fps) + WebCodecs)──▶ video.h264
 *                                       └─headless Chrome (Tone.Offline, same piano chain)───▶ audio.wav
 *   video.h264 + audio.wav ──FFmpeg──▶ out/<name>.mp4
 */
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as esbuild from 'esbuild';
import puppeteer from 'puppeteer-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');

const { values: opt } = parseArgs({
  options: {
    file: { type: 'string' },
    timeline: { type: 'string' },
    selection: { type: 'string', default: 'lead' },
    theme: { type: 'string', default: 'aurora' },
    labels: { type: 'string', default: 'none' },
    'key-labels': { type: 'string', default: 'western' },
    view: { type: 'string', default: 'classic' },
    aspect: { type: 'string', default: '16:9' },
    res: { type: 'string', default: '1080p' },
    fps: { type: 'string', default: '60' },
    title: { type: 'string' },
    out: { type: 'string' },
    seconds: { type: 'string' },
    still: { type: 'string' },
    'still-dir': { type: 'string' },
    'overlay-demo': { type: 'string' },
    mode: { type: 'string', default: 'learning' },
    pack: { type: 'string' },
    drops: { type: 'string' },
    framing: { type: 'string', default: 'full' },
    instrument: { type: 'string' },
    lyrics: { type: 'string' },
    bench: { type: 'string' },
    hash: { type: 'boolean', default: false },
    'bench-out': { type: 'string' },
    browser: { type: 'string' },
    bitrate: { type: 'string' },
    'no-audio': { type: 'boolean', default: false },
    'json-progress': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (opt.help || (!opt.file && !opt.timeline)) {
  console.log(`Usage: npm run export -- --file <song.mid> [options]
  --timeline <json>      use a prebuilt timeline instead of --file
  --selection lead|all   parts to include (default lead)
  --instrument guitar|drums   a guitar (tab + fretboard) or drum (lanes + kit) video of that part
  --theme aurora|royal-gold|tiranga|synthwave|mono
  --labels none|western|sargam|finger  note names (or the finger to use) on the falling notes
  --key-labels none|western|sargam  note names on the piano keys (default western)
  --view classic|runway|topdown|cinematic
  --aspect 16:9|9:16|1:1 --res 720p|1080p|4k --fps 30|60
  --bitrate N            video bitrate in Mbps (default scales with resolution, max 50)
  --seconds N            only render the first N seconds (preview)
  --still 0,5,30         render PNG stills at these video-relative seconds instead
  --still-dir <dir>      where stills are written (default out/stills)
  --pack cosmic-piano|golden-stage|minimal-studio|monsoon|festival   visual pack (theme + Performance Mode settings)
  --lyrics <track.json>   karaoke line from a lyric track (music-core LyricTrack, ticks)
  --framing full|song|follow   keyboard shown: all 88 keys (default), the song's range, or zoom with the notes
  --drops <s,s,...>      Performance Mode drop points (song seconds; snapped to downbeats)
  --mode learning|performance   learning: incoming notes (default); performance: light radiates from the keys
  --overlay-demo practise|test   QA: draw the learning overlay with canned key presses on stills
  --hash                 full-length determinism: hash every rendered frame (prints one digest)
  --bench N              frame-time benchmark: render N seconds of the densest passage, report fps (S4)
  --bench-out <file>     append the benchmark result (JSON line) to this file
  --out <file.mp4>       output path (default out/<name>.mp4)`);
  process.exit(opt.help ? 0 : 1);
}

const fps = Number(opt.fps);
const SIZES = {
  '16:9': { '720p': [1280, 720], '1080p': [1920, 1080], '4k': [3840, 2160] },
  '9:16': { '720p': [720, 1280], '1080p': [1080, 1920], '4k': [2160, 3840] },
  '1:1': { '720p': [720, 720], '1080p': [1080, 1080], '4k': [2160, 2160] },
};
const size = SIZES[opt.aspect]?.[opt.res];
if (!size || !Number.isFinite(fps)) throw new Error(`unsupported --aspect/--res/--fps: ${opt.aspect} ${opt.res} ${opt.fps}`);
const [width, height] = size;
// H.264 High @ Level 5.2 tops out at 62.5 Mbps; hardware encoders silently fall back to a tiny
// default bitrate when asked for more, so stay under the level cap.
const MAX_BITRATE = 50_000_000;
const bitrate = opt.bitrate
  ? Math.round(Number(opt.bitrate) * 1e6)
  : Math.min(MAX_BITRATE, Math.round(((width * height) / (1920 * 1080)) * 18_000_000 * (fps >= 50 ? 1 : 0.65)));

// ---------------------------------------------------------------- progress
let lastLine = 0;
function progress(p) {
  if (opt['json-progress']) {
    process.stdout.write(`PROGRESS ${JSON.stringify(p)}\n`);
    return;
  }
  const now = Date.now();
  if (p.frame !== undefined && p.frames) {
    if (now - lastLine < 250 && p.frame < p.frames) return;
    lastLine = now;
    const pct = p.frame / p.frames;
    const bar = '█'.repeat(Math.round(pct * 30)).padEnd(30, '░');
    process.stderr.write(`\r  ${p.stage.padEnd(6)} ${bar} ${(pct * 100).toFixed(1).padStart(5)}%  ${p.frame}/${p.frames}  ${(p.fps ?? 0).toFixed(1)} fps   `);
    if (p.frame >= p.frames) process.stderr.write('\n');
  } else {
    process.stderr.write(`• ${p.message ?? p.stage}\n`);
  }
}

// ---------------------------------------------------------------- 1. timeline
// a work folder per export, so two exports at once never share files
const work = path.join(ROOT, '.cache', 'export', `job-${process.pid}-${Date.now().toString(36)}`);
mkdirSync(work, { recursive: true });
let timelinePath = opt.timeline ? path.resolve(opt.timeline) : null;
if (opt.instrument && !['guitar', 'drums'].includes(opt.instrument)) throw new Error('--instrument must be guitar or drums');
if (opt.instrument && !opt.file) throw new Error('--instrument needs --file (the MIDI song)');
if (opt.instrument) {
  // guitar / drum video: the instrument's part, with the app's own builder (music-core)
  timelinePath = path.join(work, `timeline.${opt.instrument}.json`);
  progress({ stage: 'analyse', message: `${opt.instrument} part of ${path.basename(opt.file)}` });
  const script = path.join(work, 'instrument-timeline.mjs');
  await esbuild.build({ entryPoints: [path.join(HERE, 'instrument-timeline.ts')], bundle: true, platform: 'node', format: 'esm', outfile: script, logLevel: 'error' });
  const r = spawnSync(process.execPath, [script, path.resolve(opt.file), opt.instrument, timelinePath], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`could not build the ${opt.instrument} part: ${r.stderr || r.error}`);
}
if (!timelinePath) {
  timelinePath = path.join(work, 'timeline.json');
  progress({ stage: 'analyse', message: `analysing ${path.basename(opt.file)}` });
  const r = spawnSync(
    'uv',
    ['run', '--project', path.join(ROOT, 'services', 'analyzer'), 'analyzer-cli', path.resolve(opt.file), '-o', timelinePath, '--selection', opt.selection],
    { cwd: ROOT, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error(`analyzer failed: ${r.stderr || r.error}`);
}
const timeline = JSON.parse(readFileSync(timelinePath, 'utf8'));
if (opt.drops) {
  // the learner's drop markers or reviewed song sections (P4.3 / P5.3) travel with the timeline
  timeline.drops = opt.drops.split(',').map(Number).filter((x) => Number.isFinite(x) && x >= 0).slice(0, 64);
  timelinePath = path.join(work, 'timeline.drops.json');
  writeFileSync(timelinePath, JSON.stringify(timeline));
}
// karaoke lyrics (C6.2): a lyric track in ticks, drawn over every frame
const lyrics = opt.lyrics ? JSON.parse(readFileSync(path.resolve(opt.lyrics), 'utf8')) : undefined;
const title = opt.title ?? timeline.meta.title;
const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'render';
const outFile = path.resolve(
  opt.out ?? path.join(ROOT, 'out', `${slug}_${opt.instrument ? opt.instrument + '_' : ''}${opt.view === 'classic' ? '' : opt.view + '_'}${opt.pack ?? opt.theme}_${opt.aspect.replace(':', 'x')}_${opt.res}${fps}.mp4`),
);
mkdirSync(path.dirname(outFile), { recursive: true });

// ---------------------------------------------------------------- 2. bundle the render page
progress({ stage: 'bundle', message: 'bundling render page' });
const pageDir = path.join(work, 'page');
mkdirSync(pageDir, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(HERE, '..', 'page', 'render.ts')],
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  minify: true,
  outfile: path.join(pageDir, 'bundle.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'error',
});
// fonts are bundled (OFL, @fontsource) and served locally: no network, and the same glyphs every
// run (a slow or failed web-font download used to swap in a fallback font and break determinism)
const FONTS = [
  ['Cinzel', 500, 'cinzel'], ['Cinzel', 600, 'cinzel'], ['Cinzel', 700, 'cinzel'],
  ['Outfit', 300, 'outfit'], ['Outfit', 400, 'outfit'], ['Outfit', 600, 'outfit'], ['Outfit', 700, 'outfit'],
];
const fontFaces = FONTS.map(([family, weight, pkg]) => {
  const file = `${pkg}-latin-${weight}-normal.woff2`;
  copyFileSync(path.join(ROOT, 'node_modules', '@fontsource', pkg, 'files', file), path.join(pageDir, file));
  return `@font-face{font-family:${family};font-weight:${weight};font-style:normal;font-display:block;src:url(/${file}) format('woff2')}`;
}).join('');
// the piano samples too (bundled with the web app): the audio render needs no network either
const SAMPLES = path.join(ROOT, 'apps', 'web', 'public', 'audio', 'salamander');
for (const f of readdirSync(SAMPLES)) if (f.endsWith('.mp3')) copyFileSync(path.join(SAMPLES, f), path.join(pageDir, f));
writeFileSync(
  path.join(pageDir, 'index.html'),
  `<!doctype html><html><head><meta charset="utf-8">
<style>${fontFaces}</style>
<style>html,body{margin:0;background:#000}canvas{display:block}</style></head>
<body><canvas id="stage"></canvas><script type="module" src="/bundle.js"></script></body></html>`,
);

// ---------------------------------------------------------------- 3. static server
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x').pathname;
  const file = url === '/timeline.json' ? timelinePath : url === '/' ? path.join(pageDir, 'index.html') : path.join(pageDir, path.basename(url));
  if (!existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

// ---------------------------------------------------------------- 4. headless browser
function findBrowser() {
  const candidates = [
    opt.browser,
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('No Chrome/Edge found. Pass --browser <path> or set CHROME_PATH.');
  return found;
}

const browser = await puppeteer.launch({
  executablePath: findBrowser(),
  headless: true,
  protocolTimeout: 0,
  args: [
    process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=default',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--enable-gpu-rasterization',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
});

const videoPath = path.join(work, 'video.bin');
const audioPath = path.join(work, 'audio.wav');
const videoOut = createWriteStream(videoPath);
const audioOut = createWriteStream(audioPath);
let ok = false;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => process.stderr.write(`[page] ${e.message}\n`));
  page.on('console', (m) => m.type() === 'error' && process.stderr.write(`[page] ${m.text()}\n`));
  await page.exposeFunction('__chunk', (b64) => void videoOut.write(Buffer.from(b64, 'base64')));
  await page.exposeFunction('__audioChunk', (b64) => void audioOut.write(Buffer.from(b64, 'base64')));
  await page.exposeFunction('__progress', (p) => progress(p));
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle0' });
  await page.setViewport({ width: 800, height: 450 });

  if (opt.hash) {
    const cfg = { width, height, fps, theme: opt.theme, labels: opt.labels, keyLabels: opt['key-labels'], view: opt.view, title: opt.title, mode: opt.mode, framing: opt.framing, lyrics, pack: opt.pack, limitSeconds: opt.seconds ? Number(opt.seconds) : undefined };
    const r = await page.evaluate((c) => window.__hash(c), cfg);
    process.stdout.write(`HASH ${JSON.stringify(r)}\n`);
    ok = true;
    process.exitCode = 0;
  } else if (opt.bench) {
    const cfg = { width, height, fps, theme: opt.theme, labels: opt.labels, keyLabels: opt['key-labels'], view: opt.view, title: opt.title, mode: opt.mode, framing: opt.framing, lyrics, pack: opt.pack };
    const { frameMs, gpu, notes } = await page.evaluate((c, s) => window.__bench(c, s), cfg, Number(opt.bench));
    const sorted = [...frameMs].sort((a, b) => a - b);
    const avg = frameMs.reduce((a, b) => a + b, 0) / frameMs.length;
    const p = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    const worst1 = sorted.slice(Math.floor(sorted.length * 0.99));
    const low1 = 1000 / (worst1.reduce((a, b) => a + b, 0) / worst1.length);
    const result = {
      at: new Date().toISOString(), file: path.basename(opt.file ?? opt.timeline), notes, view: opt.view, theme: opt.theme, res: opt.res, aspect: opt.aspect,
      keyLabels: opt['key-labels'], frames: frameMs.length, avgMs: +avg.toFixed(2), p50Ms: +p(0.5).toFixed(2), p99Ms: +p(0.99).toFixed(2), maxMs: +sorted[sorted.length - 1].toFixed(2),
      avgFps: +(1000 / avg).toFixed(1), low1Fps: +low1.toFixed(1), gpu,
    };
    progress({ stage: 'bench', message: `${opt.view} ${opt.res}: avg ${result.avgFps} fps, 1% low ${result.low1Fps} fps, p99 ${result.p99Ms} ms on ${gpu}` });
    if (opt['bench-out']) {
      const { appendFileSync } = await import('node:fs');
      appendFileSync(path.resolve(opt['bench-out']), JSON.stringify(result) + '\n');
    }
    ok = true;
    process.exitCode = 0;
  } else if (opt.still) {
    // song-relative seconds, e.g. --still 0,4.5,30  (0 = first frame of the video)
    const times = opt.still.split(',').map((s) => timeline.meta.trimStart + Number(s));
    const cfg = { width, height, fps, bitrate, theme: opt.theme, labels: opt.labels, keyLabels: opt['key-labels'], view: opt.view, title: opt.title, overlayDemo: opt['overlay-demo'], mode: opt.mode, framing: opt.framing, lyrics, pack: opt.pack };
    const { images, gpu } = await page.evaluate((c, t) => window.__stills(c, t), cfg, times);
    const dir = opt['still-dir'] ? path.resolve(opt['still-dir']) : path.join(ROOT, 'out', 'stills');
    mkdirSync(dir, { recursive: true });
    images.forEach((b64, i) => {
      const f = path.join(dir, `${slug}_${opt.view}_${opt.pack ?? opt.theme}_${opt.aspect.replace(':', 'x')}_${opt.still.split(',')[i]}s.png`);
      writeFileSync(f, Buffer.from(b64, 'base64'));
      progress({ stage: 'still', message: f });
    });
    progress({ stage: 'still', message: `GPU: ${gpu}` });
    ok = true;
    process.exitCode = 0;
  } else {

  progress({ stage: 'video', message: `rendering ${width}x${height} @ ${fps} fps` });
  const result = await page.evaluate(
    (cfg) => window.__export(cfg),
    {
      width,
      height,
      fps,
      bitrate,
      theme: opt.theme,
      labels: opt.labels,
      keyLabels: opt['key-labels'],
      view: opt.view,
      mode: opt.mode, framing: opt.framing, lyrics,
      pack: opt.pack,
      title: opt.title,
      limitSeconds: opt.seconds ? Number(opt.seconds) : undefined,
    },
  );
  progress({ stage: 'video', message: `encoded ${result.frames} frames via ${result.mode} (${result.codec}) on ${result.gpu}` });
  await new Promise((r) => videoOut.end(r));
  if (result.mode === 'webcodecs') {
    // guard against encoders that ignore the requested bitrate (seen with AMD at 4K)
    const actual = (statSync(videoPath).size * 8) / (result.frames / fps);
    progress({ stage: 'video', message: `bitrate ${(actual / 1e6).toFixed(1)} Mbps (target ${(bitrate / 1e6).toFixed(0)})` });
    // flat 2D guitar / drum views compress far below any target: only the 3D engine is checked
    if (!opt.instrument && actual < bitrate * 0.25) {
      throw new Error(
        `encoder ignored the bitrate (${(actual / 1e6).toFixed(1)} of ${(bitrate / 1e6).toFixed(0)} Mbps); retry with a lower --bitrate`,
      );
    }
  }

  let hasAudio = !opt['no-audio'];
  if (hasAudio) {
    progress({ stage: 'audio', message: opt.instrument ? `rendering ${opt.instrument} audio offline` : 'rendering piano audio offline (Salamander Grand)' });
    try {
      const { seconds } = await page.evaluate(() => window.__renderAudio());
      await new Promise((r) => audioOut.end(r));
      const bytes = statSync(audioPath).size;
      if (bytes <= 44) throw new Error(`empty audio (${bytes} bytes, ${seconds}s)`);
      progress({ stage: 'audio', message: `audio ${seconds.toFixed(2)}s, ${(bytes / 1e6).toFixed(1)} MB` });
    } catch (e) {
      hasAudio = false;
      progress({ stage: 'audio', message: `audio failed, exporting silent video: ${e.message}` });
    }
  }
  await new Promise((r) => audioOut.end(r));

  // -------------------------------------------------------------- 5. mux
  progress({ stage: 'mux', message: 'muxing with FFmpeg' });
  // raw Annex-B H.264 carries no timestamps: generate them from the frame rate, and cut by an
  // exact duration (-shortest misbehaves without input timestamps and drops the audio)
  const videoIn =
    result.mode === 'webcodecs'
      ? ['-fflags', '+genpts', '-framerate', String(fps), '-f', 'h264', '-i', videoPath]
      : ['-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', videoPath];
  const videoCodec =
    result.mode === 'webcodecs' ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p'];
  const audioIn = hasAudio ? ['-i', audioPath] : [];
  const audioOutArgs = hasAudio
    ? ['-map', '1:a', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '320k']
    : [];
  const ff = spawn(
    'ffmpeg',
    [
      '-y', '-hide_banner', '-loglevel', 'error',
      ...videoIn, ...audioIn,
      '-map', '0:v', ...videoCodec, ...audioOutArgs,
      '-t', (result.frames / fps).toFixed(6),
      '-movflags', '+faststart', outFile,
    ],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );
  const code = await new Promise((r) => ff.on('close', r));
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}`);
  ok = true;
  // the timeline the video was made from, next to it (frame counts and note times can be checked)
  copyFileSync(timelinePath, outFile.replace(/\.mp4$/i, '') + '.timeline.json');
  progress({ stage: 'done', file: path.basename(outFile), message: `wrote ${outFile}` });
  }
} finally {
  await browser.close();
  server.close();
  await Promise.all([videoOut, audioOut].map((s) => (s.writableEnded ? null : new Promise((r) => s.end(r)))));
  if (ok && !process.env.KEEP_TEMP) rmSync(work, { recursive: true, force: true });
}
