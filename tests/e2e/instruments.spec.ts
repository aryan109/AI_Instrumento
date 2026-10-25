import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** guitar and drum views: Learn with an e-kit and a MIDI guitar (mocked Web MIDI), Perform live and recorded */

async function mockMidi(page: Page) {
  await page.addInitScript(() => {
    const listeners: ((e: { data: number[]; timeStamp: number }) => void)[] = [];
    const input = {
      id: 'mock-kit',
      name: 'Mock e-Drums',
      state: 'connected',
      set onmidimessage(fn: (e: { data: number[]; timeStamp: number }) => void) {
        listeners[0] = fn;
      },
      get onmidimessage() {
        return listeners[0];
      },
    };
    (navigator as any).requestMIDIAccess = async () => ({ inputs: new Map([['mock-kit', input]]), onstatechange: null });
    (window as any).__midiSend = (data: number[]) => listeners[0]?.({ data, timeStamp: performance.now() });
  });
}

async function importBand(page: Page): Promise<string> {
  await page.goto('/library');
  await page.locator('.library input[type=file]').setInputFiles({ name: 'band.mid', mimeType: 'audio/midi', buffer: readFileSync(path.resolve('fixtures/instruments/band.mid')) });
  await page.waitForURL(/\/learn\?song=/, { timeout: 30_000 });
  return new URL(page.url()).searchParams.get('song')!;
}

test('learn on drums: the e-kit view, and any snare note counts as the snare', async ({ page }) => {
  test.slow();
  await mockMidi(page);
  const id = await importBand(page);
  await page.goto(`/learn?song=${encodeURIComponent(id)}&instrument=drums`);
  const choice = page.getByTestId('instrument-choice');
  await expect(choice.getByRole('tab', { name: 'Drums' })).toHaveAttribute('aria-selected', 'true', { timeout: 30_000 });
  await expect(choice.getByRole('tab', { name: 'Guitar' })).toBeEnabled();
  await expect(page.getByTestId('drums-stage')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Drum pads' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__instrumentStage?.notes)).toBeGreaterThan(50);
  await page.getByTestId('drums-stage').screenshot({ path: 'evidence/instruments/learn-drums.png' });

  await page.locator('.mode-tabs button', { hasText: /Practise/ }).click();
  await page.locator('.seg button', { hasText: '1×' }).click();
  await page.locator('.learn-controls .play').click();
  await expect.poll(() => page.evaluate(() => (window as any).__learnRunner?.wait?.awaiting?.length ?? 0), { timeout: 15_000 }).toBeGreaterThan(0);
  // play what is asked, the way an e-kit sends it: snare as 40 (rim-shot snare) instead of 38
  let sentAlt = false;
  let steps = 0;
  for (let i = 0; i < 80 && steps < 8; i++) {
    const want: number[] = await page.evaluate(() => [...((window as any).__learnRunner.wait?.awaiting ?? [])]);
    if (!want.length) {
      await page.waitForTimeout(100);
      continue;
    }
    steps++;
    for (const p of want) {
      const raw = p === 38 ? 40 : p;
      sentAlt ||= raw !== p;
      await page.evaluate((n) => {
        (window as any).__midiSend([0x99, n, 100]);
        (window as any).__midiSend([0x89, n, 0]);
      }, raw);
    }
    await page.waitForTimeout(150);
  }
  expect(sentAlt).toBe(true);
  await expect(page.locator('.learn-side .stats')).toContainText(/Notes done([4-9]|\d{2})/);
});

test('learn on guitar: tab highway and fretboard; the MIDI guitar strings come from its channels', async ({ page }) => {
  test.slow();
  const id = await importBand(page);
  await page.goto(`/learn?song=${encodeURIComponent(id)}`);
  await page.getByTestId('instrument-choice').getByRole('tab', { name: 'Guitar' }).click({ timeout: 30_000 });
  await expect(page.getByTestId('guitar-stage')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__instrumentStage?.notes)).toBe(72);
  await page.getByTestId('guitar-stage').screenshot({ path: 'evidence/instruments/learn-guitar.png' });
  // and back to the piano
  await page.getByTestId('instrument-choice').getByRole('tab', { name: 'Piano' }).click();
  await expect(page.getByTestId('guitar-stage')).toHaveCount(0);
});

test('perform on drums: the kit lights what you hit; a recorded take comes back as drums', async ({ page }) => {
  test.slow();
  await page.goto('/perform');
  await expect.poll(() => page.evaluate(() => typeof (window as any).__perform?.press), { timeout: 30_000 }).toBe('function');
  await page.getByTestId('perform-instrument').selectOption('drums');
  await expect(page.getByTestId('perform-drums')).toBeVisible();
  await page.getByTestId('rec-start').click();
  for (const p of [36, 42, 40, 42, 36, 42, 38, 49]) {
    await page.evaluate((n) => (window as any).__perform.press(n, 100), p);
    await page.waitForTimeout(90);
    await page.evaluate((n) => (window as any).__perform.release(n), p);
  }
  await expect.poll(() => page.evaluate(() => (window as any).__performView?.notes)).toBeGreaterThan(5);
  await page.getByTestId('perform-drums').screenshot({ path: 'evidence/instruments/perform-drums.png' });
  await page.getByTestId('rec-stop').click();
  await expect(page.getByTestId('rec-saved')).toBeVisible({ timeout: 15_000 });
  const href = await page.getByTestId('rec-saved').getByRole('link', { name: 'Practise it' }).getAttribute('href');
  await page.goto(href!);
  await expect(page.getByTestId('instrument-choice').getByRole('tab', { name: 'Drums' })).toBeEnabled({ timeout: 30_000 });
});

test('a drum take exports as a drum video: lanes and kit, the right length, with sound', async ({ page }) => {
  test.slow();
  await page.goto('/perform');
  await expect.poll(() => page.evaluate(() => typeof (window as any).__perform?.press), { timeout: 30_000 }).toBe('function');
  await page.getByTestId('perform-instrument').selectOption('drums');
  await page.getByTestId('rec-start').click();
  for (const p of [36, 42, 38, 42, 36, 46, 38, 49]) {
    await page.evaluate((n) => (window as any).__perform.press(n, 100), p);
    await page.waitForTimeout(150);
    await page.evaluate((n) => (window as any).__perform.release(n), p);
  }
  await page.getByTestId('rec-stop').click();
  const panel = page.getByTestId('rec-saved');
  await expect(panel.getByTestId('export-instrument').getByRole('button', { name: 'Drums' })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByRole('button', { name: '720P' }).click();
  await panel.getByRole('button', { name: '30 fps' }).click();
  await panel.getByRole('button', { name: /Render vertical MP4/ }).click();
  const link = panel.getByRole('link', { name: /Download .*\.mp4/ });
  await expect(link).toBeVisible({ timeout: 240_000 });
  const name = (await link.innerText()).replace(/^Download /, '');
  expect(name).toContain('_drums_');
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,nb_read_frames,width,height', '-of', 'json', path.resolve('out', name)]).toString());
  const video = probe.streams.find((s: any) => s.codec_type === 'video');
  expect([video.width, video.height]).toEqual([720, 1280]);
  expect(probe.streams.some((s: any) => s.codec_type === 'audio')).toBe(true);
  const tl = JSON.parse(readFileSync(path.resolve('out', name.replace(/\.mp4$/, '.timeline.json')), 'utf8'));
  expect(tl.meta.instrument).toBe('drums');
  expect(Math.abs(Number(video.nb_read_frames) - Math.ceil((tl.meta.trimEnd - tl.meta.trimStart) * 30))).toBeLessThanOrEqual(1);
});
