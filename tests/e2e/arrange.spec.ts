import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** C6.3: arrangement suggestions from the analysis → edit → multi-track MIDI → keep as a song */
test('arrange: generate parts, edit, download MIDI, keep as a new song and open it in Learn', async ({ page }) => {
  test.slow();
  await page.goto(`/debug/timeline?song=${encodeURIComponent('example:jan gan man_piano_lead.mid')}`);
  await expect(page.getByTestId('piano-roll')).toBeVisible({ timeout: 30_000 });
  const analysis = page.getByTestId('analysis-panel');
  const start = analysis.getByTestId('analyse');
  if (await start.isVisible()) await start.click();
  await expect(analysis.getByTestId('an-key')).toContainText('major', { timeout: 30_000 });

  const panel = page.getByTestId('arrange-panel');
  await panel.getByLabel('Arrangement style').selectOption('pop');
  await panel.getByTestId('arrange-generate').click();
  const parts = panel.getByTestId('arrange-parts').locator('li');
  await expect(parts).toHaveCount(4);
  await expect(parts.first()).toContainText('Suggestion: Guitar (Pop)');
  await expect(panel).toContainText('Suggestions to start from');

  // edit: remove the keys; an octave move that would leave the guitar's range is not offered; softer
  await parts.filter({ hasText: 'Keys' }).getByRole('button', { name: 'remove' }).click();
  await expect(parts).toHaveCount(3);
  const guitar = parts.filter({ hasText: 'Guitar' });
  await expect(guitar.getByRole('button', { name: 'octave ↑' })).toBeDisabled();
  const before = await guitar.locator('.conf').innerText();
  await guitar.getByRole('button', { name: 'softer' }).click();
  await expect(guitar.locator('.conf')).not.toHaveText(before);

  const download = page.waitForEvent('download');
  await panel.getByTestId('arrange-download').click();
  const file = await (await download).path();
  const bytes = readFileSync(file!);
  expect(bytes.subarray(0, 4).toString()).toBe('MThd');
  expect(bytes.readUInt16BE(8)).toBe(1); // format 1
  expect(bytes.readUInt16BE(10)).toBe(5); // conductor + melody + 3 parts

  await panel.getByTestId('arrange-keep').click();
  await expect(panel.getByTestId('arrange-saved')).toContainText('Saved', { timeout: 15_000 });
  await panel.getByTestId('arrange-saved').getByRole('link', { name: 'learn it' }).click();
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.learn-title strong')).toContainText(/arrangement/i);
});
