// Screenshots of every screen from the built app pages (apps/web/.next-android), landscape and portrait.
// Usage (repo root): node design/ui-redesign/capture.mjs design/ui-redesign [optional regex of section folders]
import { createRequire } from 'node:module';
import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const require = createRequire('E:/Ventures/AI_Instrumento/package.json');
const puppeteer = require('puppeteer-core');
const ROOT = 'E:/Ventures/AI_Instrumento/apps/web/.next-android';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index';
  let f = path.join(ROOT, p);
  if (!existsSync(f) || statSync(f).isDirectory()) f += '.html';
  if (!existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'content-length': statSync(f).size });
  createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(4322, '127.0.0.1', r));
const OUT = process.argv[2];
import { mkdirSync } from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--host-resolver-rules=MAP tauri.localhost 127.0.0.1:4322', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--hide-scrollbars'] });
const SIZES = { landscape: { width: 1480, height: 924, deviceScaleFactor: 1, isMobile: false, hasTouch: true }, portrait: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true } };
const problems = [];
const ONLY = process.argv[3] ? new RegExp(process.argv[3]) : null;

async function newPage(size, android) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${page.url()}: ${String(e).slice(0, 160)}`));
  page.on('dialog', (d) => d.accept());
  if (android)
    await page.evaluateOnNewDocument(() => {
      let n = 0;
      window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, transformCallback: (cb) => ((window[`_${++n}`] = cb), n), invoke: async (cmd) => (cmd === 'app_info' ? { os: 'android' } : cmd === 'doc_list' ? [] : null) };
    });
  await page.setViewport(SIZES[size]);
  return page;
}
async function shot(page, dir, size, full = false) {
  if (ONLY && !ONLY.test(dir)) return;
  mkdirSync(`${OUT}/${dir}`, { recursive: true });
  await sleep(500);
  await page.screenshot({ path: `${OUT}/${dir}/${size}.png`, fullPage: full });
  console.log('ok', dir, size);
}
const jsClick = (page, sel) => page.$eval(sel, (e) => e.click());
const clickText = (page, sel, text) => page.$$eval(sel, (bs, text) => bs.find((b) => b.textContent.trim().startsWith(text))?.click(), text);
const openSong = async (page) => {
  await page.waitForSelector('[data-testid="play-song"]', { timeout: 15000 });
  await page.$$eval('[data-testid="play-song"]', (bs) => bs.find((b) => b.textContent.includes('laxmi'))?.click());
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2, { timeout: 30000 });
  await page.$eval('video', (v) => { v.currentTime = 12; });
  await sleep(800);
};

const PAGES = [
  ['10-studio-home', '/'], ['11-compose', '/compose'], ['12-perform', '/perform'], ['13-media', '/media'], ['14-overlay', '/overlay'],
  ['20-learn', '/learn'], ['21-library', '/library'], ['22-results', '/results'], ['23-lessons', '/lessons'], ['24-teach', '/teach'],
  ['25-insights', '/insights'], ['26-lab', '/lab'], ['30-sync', '/sync'], ['31-privacy', '/privacy'], ['32-unlock', '/unlock'],
];
for (const [dir, url] of PAGES) {
  if (ONLY && !ONLY.test(dir)) continue;
  for (const size of ['landscape', 'portrait']) {
    const page = await newPage(size, false);
    await page.goto(`http://tauri.localhost${url}`, { waitUntil: 'networkidle2', timeout: 30000 }).catch((e) => problems.push(`${url}: ${e.message}`));
    await sleep(1200);
    await shot(page, dir, size, true);
    await page.browserContext().close();
  }
}

const step = async (name, f) => { try { await f(); } catch (e) { problems.push(`${name}: ${e.message.slice(0, 160)}`); } };
if (!ONLY || ONLY.test('play') || ONLY.test('help'))
for (const size of ['landscape', 'portrait']) {
  let page = await newPage(size, true);
  await step('list', async () => {
    await page.goto('http://tauri.localhost/play', { waitUntil: 'networkidle2' });
    await page.waitForSelector('[data-testid="play-song"]');
    await shot(page, '01-play-song-list', size, true);
    await jsClick(page, '[data-testid="help-button"]');
    await page.type('[data-testid="help-search"]', 'loop');
    await shot(page, '07-play-help-panel', size);
    await jsClick(page, '[data-testid="help-topic"]');
    await sleep(500);
    await shot(page, '08-play-guided-steps', size);
  });
  await page.browserContext().close();

  page = await newPage(size, true);
  await step('player', async () => {
    await page.goto('http://tauri.localhost/play', { waitUntil: 'networkidle2' });
    await openSong(page);
    await shot(page, '02-play-learn', size, true);
    await jsClick(page, '[data-testid="play-settings"]');
    await page.waitForSelector('[data-testid="play-sheet"]');
    await shot(page, '05-play-settings', size);
    await clickText(page, '[data-testid="play-view"] button', 'Letters');
    await jsClick(page, '[data-testid="play-sheet"] [aria-label="Close"]');
    await page.$eval('video', (v) => { v.currentTime = 14; v.muted = true; return v.play(); });
    await sleep(1500);
    await page.$eval('video', (v) => v.pause());
    await shot(page, '04-play-letters', size, true);
    await jsClick(page, '[data-testid="play-settings"]');
    await clickText(page, '[data-testid="play-view"] button', 'Video');
    await jsClick(page, '[data-testid="play-sheet"] [aria-label="Close"]');
    await clickText(page, '[role="tab"]', 'Practise');
    await sleep(300);
    await clickText(page, '.play-controls button', 'Start section');
    await sleep(1800);
    await shot(page, '03-play-practise', size, true);
    await jsClick(page, '[data-testid="play-mic"]');
    await sleep(1500);
    await shot(page, '06-play-microphone', size, true);
  });
  await page.browserContext().close();

  page = await newPage(size, true);
  await step('help', async () => {
    await page.goto('http://tauri.localhost/help', { waitUntil: 'networkidle2' });
    await sleep(800);
    await shot(page, '09-help-page', size, true);
  });
  await page.browserContext().close();
}
// the guitar and drum views, a few seconds into Learn
for (const [dir, inst] of [['27-learn-guitar', 'guitar'], ['28-learn-drums', 'drums']]) {
  if (ONLY && !ONLY.test(dir)) continue;
  for (const size of ['landscape', 'portrait']) {
    const page = await newPage(size, false);
    await step(dir, async () => {
      await page.goto(`http://tauri.localhost/learn?song=${encodeURIComponent('example:jan gan man.mid')}&instrument=${inst}`, { waitUntil: 'networkidle2', timeout: 30000 });
      await page.waitForSelector(`[data-testid="${inst}-stage"]`, { timeout: 20000 });
      await sleep(1500);
      await jsClick(page, '.learn-controls .play');
      await sleep(6000);
      await shot(page, dir, size);
    });
    await page.browserContext().close();
  }
}
console.log('PROBLEMS', problems.length ? problems.join('\n') : 'none');
await browser.close();
server.close();
