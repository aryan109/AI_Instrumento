import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** C6.3b composer: facts, named sections, chords per section, guitar shapes and tabs, drums, playback, exports */

test('composer: chords, guitar and drums for each section of a song; play, edit and export', async ({ page }) => {
  test.slow();
  await page.goto('/compose?song=' + encodeURIComponent('example:jan gan man_piano_lead.mid'));
  await expect(page.getByTestId('fact-key')).toHaveText(/D♭ major|Db major/, { timeout: 60_000 });
  await expect(page.getByTestId('fact-bpm')).toHaveText('100 BPM');
  await expect(page.getByTestId('fact-meter')).toHaveText('4/4');
  const sections = page.getByTestId('compose-section');
  expect(await sections.count()).toBeGreaterThan(2);
  await expect(page.getByTestId('section-name').first()).toHaveText('Intro');
  await expect(page.locator('.chord-box').first()).toBeVisible();
  await expect(page.getByTestId('tab-sheet')).toContainText('e|');

  // colour chords in the second section change its chart
  const second = sections.nth(1);
  const before = await second.getByTestId('chord-chart').innerText();
  await second.getByTestId('chord-mode').selectOption('colour');
  await expect(second.getByTestId('chord-chart')).not.toHaveText(before);
  await expect(second.getByTestId('chord-chart')).toContainText(/7|add9|sus/);

  // rename a section: the learner's role wins
  await second.getByTestId('section-role').selectOption('chorus');
  await expect(second.getByTestId('section-name')).toHaveText(/Chorus/);
  await expect(second).toContainText('set by you');

  // edit the drum beat: a kick on step 2
  await second.getByRole('button', { name: 'Edit drum beat' }).click();
  const cell = second.getByRole('button', { name: /^Kick step 2:/ });
  await expect(cell).toHaveAccessibleName(/off/);
  await cell.click();
  await expect(second.getByRole('button', { name: /^Kick step 2:/ })).toHaveAccessibleName(/on/);
  await expect(second.getByTestId('groove')).toContainText('(edited)');

  // play: the parts reach the synths; a muted part does not
  await page.getByTestId('part-bass').uncheck();
  await page.getByTestId('compose-play').click();
  await expect.poll(() => page.evaluate(() => (window as any).__composer.player.played.drums), { timeout: 15_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).__composer.player.played.bass)).toBe(0);
  await page.getByTestId('compose-play').click();
  await expect(page.getByTestId('compose-play')).toHaveText(/Play/);

  // choices are kept on this device
  await page.reload();
  await expect(page.getByTestId('compose-section').nth(1).getByTestId('section-name')).toHaveText(/Chorus/, { timeout: 60_000 });

  const midi = page.waitForEvent('download');
  await page.getByTestId('export-midi').click();
  expect((await midi).suggestedFilename()).toMatch(/_composition\.mid$/);
  const txt = page.waitForEvent('download');
  await page.getByTestId('export-tab').click();
  const file = await (await txt).path();
  const text = readFileSync(file!, 'utf-8');
  expect(text).toContain('CHORD SHAPES');
  expect(text).toMatch(/\[Chorus/);

  await page.getByTestId('keep-composition').click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved as' })).toBeVisible();
});

test('composer: a played take gets its tempo, 3/4 metre and bar 1 from the playing', async ({ page }) => {
  test.slow();
  await page.goto('/library');
  const bytes = readFileSync(path.resolve('fixtures/compose/played_take.mid'));
  await page.locator('.library input[type=file]').setInputFiles({ name: 'played_take.mid', mimeType: 'audio/midi', buffer: bytes });
  // importing opens the song in Learn; compose it from there
  await page.waitForURL(/\/learn\?song=/, { timeout: 30_000 });
  const id = new URL(page.url()).searchParams.get('song')!;
  await page.goto('/compose?song=' + encodeURIComponent(id));
  // an imported file starts on its own grid (a placeholder 120 BPM, 4/4) …
  await expect(page.getByTestId('fact-bpm')).toHaveText('120 BPM', { timeout: 60_000 });
  // … beat tracking finds the real tempo (104) and the waltz metre
  await page.getByTestId('grid-choice').selectOption('estimate');
  await expect(page.getByTestId('fact-meter')).toHaveText('3/4', { timeout: 60_000 });
  const bpm = Number((await page.getByTestId('fact-bpm').innerText()).replace(/\D/g, ''));
  expect(Math.abs(bpm - 104)).toBeLessThanOrEqual(3);
  await expect(page.getByTestId('strum').first()).toContainText(/3\/4|Waltz/);
  await expect(page.getByTestId('tab-sheet')).toContainText('found from the playing');
});
