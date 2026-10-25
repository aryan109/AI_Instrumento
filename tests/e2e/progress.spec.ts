import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

/**
 * L3 journeys: rhythm mode, mastery, recommendations, resume, import + library, results.
 * Timed modes are driven through the dev hook `window.__learnRunner` at exact song times.
 */

const MIDI = path.resolve(process.cwd(), 'examples/jan gan man_piano_lead.mid');

async function openLearn(page: Page, query = '') {
  await page.goto(`/learn${query}`);
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
}

async function chooseMode(page: Page, name: RegExp) {
  await page.locator('.mode-tabs button', { hasText: name }).click();
}

/** start the selected timed mode and press every expected note on time (skip some if asked) */
async function playPerfect(page: Page, opts: { skip?: number[]; rhythm?: boolean } = {}) {
  await page.locator('.learn-controls .play').click();
  await expect(page.locator('.callout')).toHaveText(/[1-4]/, { timeout: 5_000 });
  await page.evaluate(async ({ skip, rhythm }) => {
    const run = (window as any).__learnRunner;
    const host = (t: number) => run.t0Host + ((t - run.t0Song) / run.d.tempo) * 1000;
    const notes = [...(run.d.notes as { start: number; pitch: number }[])].sort((a, b) => a.start - b.start);
    let lastStart = -1;
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      if (skip.includes(i)) continue;
      if (rhythm && Math.abs(n.start - lastStart) < 0.035) continue; // one tap per chord
      lastStart = n.start;
      const at = host(n.start + 0.005);
      const wait = at - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      run.press(rhythm ? 60 : n.pitch, at);
      run.release(rhythm ? 60 : n.pitch);
    }
  }, { skip: opts.skip ?? [], rhythm: !!opts.rhythm });
  await expect(page.locator('.callout')).toHaveText('Section complete', { timeout: 30_000 });
}

test('rhythm mode: any key counts, every onset on time = 100%, with timing feedback', async ({ page }) => {
  await openLearn(page);
  await chooseMode(page, /Rhythm/);
  await expect(page.getByTestId('tap-pad')).toBeVisible();
  await page.locator('.tempo input').fill('1');
  await playPerfect(page, { rhythm: true });
  await expect(page.locator('.result-card')).toContainText('Rhythm: 100% hit, 100% on beat');
  await expect(page.locator('.live-score')).toContainText('0 missed · 0 extra');
  await expect(page.locator('.history li').first()).toContainText('rhythm');
});

test('mastery: three passing tests master a section; coach suggests the next step', async ({ page }) => {
  test.slow(); // three full timed runs with count-ins
  await openLearn(page);
  await chooseMode(page, /Test/);
  await page.locator('.tempo input').fill('1');
  await expect(page.getByTestId('stage')).toContainText('Not started');

  await playPerfect(page);
  await expect(page.getByTestId('stage')).toContainText('Passed · 1 of 3');
  await expect(page.getByTestId('recommendation')).toContainText('Test again (1 of 3)');
  await expect(page.getByTestId('hit-marker').or(page.locator('.result-card'))).toBeVisible();

  await playPerfect(page);
  await playPerfect(page);
  await expect(page.getByTestId('stage')).toContainText('Mastered');
  await expect(page.locator('.learn-sections li').first()).toContainText('★');
  await expect(page.getByTestId('recommendation')).toContainText('Move on to the next step');
  await page.getByTestId('recommendation').getByRole('button', { name: 'Go' }).click();
  await expect(page.locator('.learn-sections li button.on')).toContainText('Section 2');
});

test('a failed test explains the gap and suggests a remedy; "Not now" hides it', async ({ page }) => {
  await openLearn(page);
  await chooseMode(page, /Test/);
  await page.locator('.tempo input').fill('1');
  await playPerfect(page, { skip: [0, 3, 5, 8] });
  await expect(page.getByTestId('stage')).toContainText('Learning');
  const rec = page.getByTestId('recommendation');
  await expect(rec).toContainText('Not passed yet: right notes');
  const title = await rec.locator('strong').innerText();
  await rec.getByRole('button', { name: 'Not now' }).click();
  await expect(rec.locator('strong')).not.toHaveText(title);
});

test('resume: the step, mode and tempo come back after a reload, and the library offers Continue', async ({ page }) => {
  await openLearn(page);
  await page.getByRole('tab', { name: 'Bracketed' }).click();
  await page.locator('.steps button').nth(4).click();
  await chooseMode(page, /Practise/);
  await page.locator('.tempo input').fill('0.65');
  await page.waitForTimeout(300);
  await page.reload();
  await expect(page.locator('.steps button.on')).toContainText('Join · Sections 2–3', { timeout: 30_000 });
  await expect(page.locator('.mode-tabs button.on')).toHaveText('2 · Practise');
  await expect(page.locator('.tempo')).toContainText('65%');

  await page.goto('/library');
  await expect(page.getByTestId('continue')).toContainText('Bracketed step 5');
  await page.getByTestId('continue').getByRole('link', { name: 'Continue →' }).click();
  await expect(page.locator('.steps button.on')).toContainText('Join · Sections 2–3', { timeout: 30_000 });
});

test('import: a MIDI file is kept on the device, deduplicated, and listed in the library', async ({ page }) => {
  test.slow();
  await page.goto('/library');
  await page.locator('.upload input[type=file]').setInputFiles(MIDI);
  await expect(page).toHaveURL(/\/learn\?song=upload%3A/, { timeout: 30_000 });
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  const url = page.url();

  // reload: opens from the device, not from the analyzer upload
  await page.reload();
  await expect(page.locator('.learn-title strong')).toHaveText('Jan Gan Man', { timeout: 30_000 });

  // the same file again does not create a second copy
  await page.goto('/library');
  await page.locator('.upload input[type=file]').setInputFiles(MIDI);
  await expect(page).toHaveURL(url, { timeout: 30_000 });
  await page.goto('/library');
  await expect(page.locator('.song-row', { hasText: 'imported' })).toHaveCount(1);
});

test('results screen: mastery table, timing histogram and bias, attempts, no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await openLearn(page);
  await chooseMode(page, /Test/);
  await page.locator('.tempo input').fill('1');
  await playPerfect(page, { skip: [2] });
  await page.getByRole('link', { name: 'Results' }).click();
  await expect(page.getByTestId('mastery-table')).toContainText('Section 1');
  await expect(page.locator('.histogram rect').first()).toBeAttached();
  await expect(page.getByTestId('bias')).toContainText('timed notes');
  await expect(page.locator('.attempts tbody tr').first()).toContainText('1 missed');
  await expect(page.getByTestId('results-rec')).toBeVisible();
  expect(errors.filter((e) => !/favicon|salamander|Failed to load resource/i.test(e))).toEqual([]);
});

test('Web MIDI: a connected keyboard is named, and notes from it are scored', async ({ page }) => {
  await page.addInitScript(() => {
    const listeners: ((e: { data: number[]; timeStamp: number }) => void)[] = [];
    const input = {
      id: 'mock-1',
      name: 'Mock Piano 61',
      state: 'connected',
      set onmidimessage(fn: (e: { data: number[]; timeStamp: number }) => void) {
        listeners[0] = fn;
      },
      get onmidimessage() {
        return listeners[0];
      },
    };
    const access = { inputs: new Map([['mock-1', input]]), onstatechange: null };
    (navigator as any).requestMIDIAccess = async () => access;
    (window as any).__midiSend = (data: number[]) => listeners[0]?.({ data, timeStamp: performance.now() });
  });
  await openLearn(page);
  await expect(page.getByTestId('input-hint')).toContainText('Mock Piano 61');
  await page.locator('.mode-tabs button', { hasText: /Practise/ }).click();
  await page.locator('.seg button', { hasText: '1×' }).click();
  await page.locator('.learn-controls .play').click();
  await expect(page.locator('.callout')).toHaveText(/Play /, { timeout: 15_000 });
  const first = await page.evaluate(() => (window as any).__learnRunner.wait.awaiting[0] as number);
  await page.evaluate((p) => (window as any).__midiSend([0x90, p, 90]), first);
  await expect(page.locator('.learn-side .stats')).toContainText('Notes done1');
});

test('a stalled page still scores on-time presses (timestamps, not processing time, decide)', async ({ page }) => {
  await openLearn(page);
  await chooseMode(page, /Test/);
  await page.locator('.tempo input').fill('1');
  await page.locator('.learn-controls .play').click();
  await expect(page.locator('.callout')).toHaveText(/[1-4]/, { timeout: 5_000 });
  await page.evaluate(async () => {
    const run = (window as any).__learnRunner;
    const host = (t: number) => run.t0Host + ((t - run.t0Song) / run.d.tempo) * 1000;
    const notes = [...(run.d.notes as { start: number; pitch: number }[])].sort((a, b) => a.start - b.start);
    for (let i = 0; i < notes.length; i++) {
      const at = host(notes[i].start + 0.005);
      const wait = at - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      // the 4th note's event arrives while the main thread is blocked for 600 ms (> the accept window)
      if (i === 3) {
        const until = performance.now() + 600;
        while (performance.now() < until) {
          /* stall */
        }
      }
      run.press(notes[i].pitch, at);
      run.release(notes[i].pitch);
    }
  });
  await expect(page.locator('.callout')).toHaveText('Section complete', { timeout: 30_000 });
  await expect(page.locator('.result-card')).toContainText('Test: 100%');
});

test('import builds the lesson on the device: works with the analyzer upload blocked (L1.4)', async ({ page }) => {
  let analyzerCalls = 0;
  await page.route('**/api/analyzer/scores**', (route) => {
    analyzerCalls += 1;
    return route.abort();
  });
  await page.goto('/library');
  await page.locator('.upload input[type=file]').setInputFiles(path.resolve(process.cwd(), 'fixtures/midi/two_hands_two_tracks.mid'));
  await expect(page).toHaveURL(/\/learn\?song=upload%3A/, { timeout: 30_000 });
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.learn-title strong')).toHaveText('Two Hands Two Tracks');
  expect(analyzerCalls).toBe(0);
  const builder = await page.evaluate(async () => {
    const lib = (window as any).__learnStores.library;
    return (await lib.listSongs()).map((s: { builder?: string }) => s.builder);
  });
  expect(builder).toEqual(['device']);
});

test('first run: a welcome on the library until it is dismissed', async ({ page }) => {
  await page.goto('/library');
  await expect(page.getByTestId('welcome')).toBeVisible();
  await page.getByTestId('welcome-dismiss').click();
  await expect(page.getByTestId('welcome')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.library')).toBeVisible();
  await expect(page.getByTestId('welcome')).toHaveCount(0);
});
