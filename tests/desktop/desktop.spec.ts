import { test, expect, chromium, type Browser, type Page } from '@playwright/test';
import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * X1: the built Windows app itself. WebView2 exposes the DevTools protocol when asked
 * (WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS), so Playwright drives the real window: pages from the
 * static build, the analyzer through the bridge, native MIDI behind requestMIDIAccess, and the
 * songs kept across a restart. Run: npx playwright test -c playwright.desktop.config.ts
 */
const EXE = path.resolve('apps/desktop/src-tauri/target/release/keysutra-desktop.exe');
const PORT = 9333;

async function launch(dataDir: string): Promise<{ proc: ChildProcess; browser: Browser; page: Page }> {
  const proc = spawn(EXE, [], {
    // a fresh profile and a fresh app database for every run (never the real app's data)
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, WEBVIEW2_USER_DATA_FOLDER: dataDir, KEYSUTRA_DATA_DIR: path.join(dataDir, 'app') },
    stdio: 'ignore',
  });
  let browser: Browser | null = null;
  for (let i = 0; i < 100 && !browser; i++) {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);
    if (!browser) await new Promise((r) => setTimeout(r, 200));
  }
  if (!browser) throw new Error('the app did not open its DevTools port');
  let page: Page | undefined;
  for (let i = 0; i < 50 && !page; i++) {
    page = browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('tauri.localhost'));
    if (!page) await new Promise((r) => setTimeout(r, 200));
  }
  if (!page) throw new Error('no app window');
  return { proc, browser, page };
}

async function close(app: { proc: ChildProcess; browser: Browser }) {
  await app.browser.close().catch(() => undefined);
  // the app and the WebView2 processes it started (its own tree only)
  if (app.proc.pid) {
    try {
      execSync(`taskkill /PID ${app.proc.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      /* already gone */
    }
  }
  await new Promise((r) => setTimeout(r, 1500));
}

test.skip(!existsSync(EXE), 'build the app first: npm run build:exe -w @keysutra/desktop');

test('the desktop app: pages, analyzer, native MIDI, songs kept across a restart', async () => {
  test.setTimeout(420_000);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'keysutra-desktop-'));
  try {
    let app = await launch(dataDir);
    const { page } = app;
    await expect(page.locator('.library')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.dataset.shell)).toBe('desktop');
    // native MIDI answers requestMIDIAccess (no device connected on the test machine: an empty list)
    const midi = await page.evaluate(async () => {
      const a = await navigator.requestMIDIAccess();
      return { inputs: a.inputs.size, isMap: a.inputs instanceof Map };
    });
    expect(midi.isMap).toBe(true);
    // the analyzer through the bridge: Learn opens the bundled example
    await page.goto(page.url().replace(/\/library.*$/, '/learn'));
    await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('canvas').first()).toBeVisible();
    // a song imported into the app's own storage is still there after a restart
    await page.goto(page.url().replace(/\/learn.*$/, '/library'));
    await page.locator('.library input[type=file]').setInputFiles({ name: 'band.mid', mimeType: 'audio/midi', buffer: readFileSync(path.resolve('fixtures/instruments/band.mid')) });
    await page.waitForURL(/\/learn/, { timeout: 30_000 });
    await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(3000); // the WebGL stage's first frames
    await page.screenshot({ path: 'evidence/desktop/learn-window.png' });
    // video export runs inside the app (WebCodecs in WebView2): no Node, Chrome or FFmpeg needed
    await page.goto(page.url().replace(/\/learn.*$/, '/'));
    await page.getByRole('button', { name: '720P' }).click();
    await page.getByRole('button', { name: '30 fps' }).click();
    await page.getByTestId('export-in-app').click();
    await expect(page.getByTestId('export-in-app-status')).toContainText('Finished', { timeout: 240_000 });
    await expect(page.getByTestId('export-in-app-status').getByRole('link', { name: /Download .*\.mp4/ })).toBeVisible();
    await page.goto(page.url().replace(/\/(\?.*)?$/, '/library'));
    // the error log: a page error is written to a file in the app's log folder
    await page.goto(page.url().replace(/\/(\?.*)?$/, '').replace(/\/[^/]*$/, '/privacy'));
    const logDir = (await page.getByTestId('desktop-logs').locator('code').first().innerText()).trim();
    // the library lives in the app's SQLite file, not the browser profile
    const dbFile = (await page.getByTestId('desktop-db').innerText()).trim();
    expect(dbFile).toMatch(/keysutra\.db$/);
    expect(statSync(dbFile).size).toBeGreaterThan(0);
    expect(dbFile.startsWith(dataDir)).toBe(true);
    // the analyzer address: shown, checked against the analyzer, and not the Android Bluetooth picker
    const addr = page.getByTestId('analyzer-address');
    await expect(addr.getByRole('textbox')).toHaveValue('http://127.0.0.1:8000');
    await addr.getByRole('button', { name: 'Save' }).click();
    await expect(addr.getByRole('status')).toContainText(/Connected|does not answer/);
    await expect(page.getByTestId('bluetooth-midi')).toHaveCount(0);
    const marker = `test-error-${Date.now()}`;
    await page.evaluate((m) => setTimeout(() => { throw new Error(m); }, 0), marker);
    await expect.poll(() => (existsSync(path.join(logDir, 'errors.log')) ? readFileSync(path.join(logDir, 'errors.log'), 'utf8') : ''), { timeout: 10_000 }).toContain(marker);
    await close(app);
    app = await launch(dataDir);
    await expect(app.page.locator('.song-row', { hasText: /Band/i })).toBeVisible({ timeout: 30_000 });
    await app.page.screenshot({ path: 'evidence/desktop/library-after-restart.png' });
    await close(app);
  } finally {
    try {
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    } catch {
      /* WebView2 may hold the folder a moment longer; it is in the temp folder */
    }
  }
});
