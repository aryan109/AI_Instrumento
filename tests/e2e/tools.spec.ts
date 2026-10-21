import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';

/** L1/L2 tooling: tempo mode, section editing, timeline inspector, hardware lab, data export. */

async function openLearn(page: Page) {
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
}

test('steady (simplified) tempo is clearly labelled', async ({ page }) => {
  await openLearn(page);
  await expect(page.getByTestId('steady-badge')).toHaveCount(0);
  await page.getByLabel('Tempo mode').selectOption('simplifiedFixed');
  await expect(page.getByTestId('steady-badge')).toContainText('Simplified: steady 100 BPM');
  await expect(page.locator('.learn-title span')).toContainText('(steady)');
});

test('edit sections: split, join, move a boundary; edits survive a reload; reset', async ({ page }) => {
  await openLearn(page);
  const items = page.locator('.learn-sections li');
  const before = await items.count();
  const firstNotes = Number(/(\d+) notes/.exec(await items.first().innerText())![1]);
  await page.getByRole('button', { name: 'Edit sections' }).click();
  await items.first().getByRole('button', { name: 'Split' }).click();
  await expect(items).toHaveCount(before + 1);
  const a = Number(/(\d+) notes/.exec(await items.nth(0).innerText())![1]);
  const b = Number(/(\d+) notes/.exec(await items.nth(1).innerText())![1]);
  expect(a + b).toBe(firstNotes);
  // move the start of section 2 one note later: section 1 gains a note
  await items.nth(1).getByRole('button', { name: '▶' }).click();
  await expect(items.nth(0)).toContainText(`${a + 1} notes`);
  await expect(page.locator('.learn-title span')).toContainText('(edited)');

  await page.reload();
  await expect(items).toHaveCount(before + 1, { timeout: 30_000 });
  await expect(items.nth(0)).toContainText(`${a + 1} notes`);

  await page.getByRole('button', { name: 'Edit sections' }).click();
  await items.nth(0).getByRole('button', { name: 'Join next' }).click();
  await expect(items).toHaveCount(before);
  await page.getByRole('button', { name: 'Reset to automatic' }).click();
  await expect(items.first()).toContainText(`${firstNotes} notes`);
  await expect(page.locator('.learn-title span')).not.toContainText('(edited)');
});

test('timeline inspector: piano roll, bands, note table; clicking a note shows its bar.beat', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`/debug/timeline?song=${encodeURIComponent('example:jan gan man_piano_lead.mid')}`);
  await expect(page.getByTestId('piano-roll')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-note-id]')).toHaveCount(131);
  expect(await page.getByTestId('section-band').count()).toBeGreaterThan(8);
  await expect(page.getByTestId('note-table').locator('tbody tr')).toHaveCount(131);
  // the first note of Jan Gan Man is D♭4 on the downbeat of bar 9
  await page.locator('[data-note-id="0"]').click();
  await expect(page.getByTestId('selected-note')).toContainText('bar 9 · beat 1.0');
  await expect(page.getByTestId('selected-note')).toContainText('D♭4');
  await page.getByLabel('Tempo').selectOption('simplifiedFixed');
  await expect(page.locator('[data-note-id]')).toHaveCount(131);
  expect(errors.filter((e) => !/favicon|salamander|Failed to load resource/i.test(e))).toEqual([]);
});

test('inspector renders imported fixtures (tempo change, meter change, pickup)', async ({ page }) => {
  test.slow();
  for (const f of ['tempo_change_mid_song', 'timesig_44_34_68', 'pickup_bar']) {
    await page.goto('/library');
    await page.locator('.upload input[type=file]').setInputFiles(path.resolve(process.cwd(), `fixtures/midi/${f}.mid`));
    await expect(page).toHaveURL(/\/learn\?song=upload/, { timeout: 30_000 });
    const id = decodeURIComponent(new URL(page.url()).searchParams.get('song')!);
    await page.goto(`/debug/timeline?song=${encodeURIComponent(id)}`);
    await expect(page.getByTestId('piano-roll')).toBeVisible({ timeout: 30_000 });
    expect(await page.locator('[data-note-id]').count()).toBeGreaterThan(5);
  }
});

test('lab: MIDI monitor lists a (mock) keyboard and checks timestamps', async ({ page }) => {
  await page.addInitScript(() => {
    let fn: ((e: { data: number[]; timeStamp: number }) => void) | null = null;
    const input = { id: 'm1', name: 'Mock Stage 88', state: 'connected', set onmidimessage(f: typeof fn) { fn = f; }, get onmidimessage() { return fn; } };
    (navigator as any).requestMIDIAccess = async () => ({ inputs: new Map([['m1', input]]), onstatechange: null });
    (window as any).__midiSend = (d: number[]) => fn?.({ data: d, timeStamp: performance.now() });
  });
  await page.goto('/lab');
  await expect(page.getByTestId('lab-midi')).toContainText('Mock Stage 88', { timeout: 30_000 });
  for (const p of [60, 62, 64]) await page.evaluate((x) => (window as any).__midiSend([0x90, x, 80]), p);
  await expect(page.getByTestId('lab-monotonic')).toHaveText('yes');
  await page.getByRole('tab', { name: 'S2 · Latency flash' }).click();
  await page.evaluate(() => (window as any).__midiSend([0x90, 65, 80]));
  await expect(page.getByTestId('flash-panel')).toContainText('1 presses');
});

test('results can be exported as JSON for the study', async ({ page }) => {
  await openLearn(page);
  await page.goto(`/results?song=${encodeURIComponent('example:jan gan man_piano_lead.mid')}`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export data (JSON)' }).click()]);
  const file = await dl.path();
  const json = JSON.parse(readFileSync(file, 'utf8'));
  expect(json.format).toBe('keysutra-learning-export');
  expect(json.songs[0].songId).toBe('example:jan gan man_piano_lead.mid');
});
