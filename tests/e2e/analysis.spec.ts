import { test, expect, type Page } from '@playwright/test';

/**
 * P5 journeys: review the song analysis (accept / edit / reject / revert, kept across a reload and a
 * re-analysis), song-form practice sections in Learn, and the Sutra coach's evidence.
 */

const SONG = 'example:jan gan man_piano_lead.mid';

async function openInspector(page: Page) {
  await page.goto(`/debug/timeline?song=${encodeURIComponent(SONG)}`);
  await expect(page.getByTestId('piano-roll')).toBeVisible({ timeout: 30_000 });
}

async function analyse(page: Page) {
  const panel = page.getByTestId('analysis-panel');
  const start = panel.getByTestId('analyse');
  if (await start.isVisible()) await start.click();
  await expect(panel.getByTestId('an-key')).toContainText('Db major', { timeout: 30_000 });
  return panel;
}

test('analysis review: values show confidence; corrections persist, survive re-analysis, and revert', async ({ page }) => {
  test.slow(); // five page loads, two analyses and a re-analysis
  await openInspector(page);
  const panel = await analyse(page);
  await expect(panel.getByTestId('an-key')).toContainText('sure');
  await expect(panel).toContainText('4/4');
  await expect(panel.getByTestId('raga-note')).toContainText('not an identification');
  await expect(panel.getByTestId('an-raga').locator('li')).toHaveCount(3);
  await expect(page.getByTestId('form-band').first()).toBeVisible();

  // edit a chord
  await panel.locator('.chord-chip', { hasText: /^12/ }).click();
  const editor = panel.getByTestId('chord-editor');
  await editor.getByLabel('Chord').fill('Bbm');
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(panel.locator('.chord-chip', { hasText: /^12/ })).toHaveText('12Bbm');

  // split a section → it becomes the song form, and the drop follows it
  const before = await panel.getByTestId('an-sections').locator('li').count();
  await panel.getByLabel('Split at bar').fill('5');
  await panel.getByRole('button', { name: 'Split', exact: true }).click();
  await expect(panel.getByTestId('an-sections').locator('li')).toHaveCount(before + 1);
  await expect(page.locator('.learn-title')).toContainText('your song sections');

  // survives a reload and a re-analysis
  await page.reload();
  const again = await analyse(page);
  await expect(again.locator('.chord-chip', { hasText: /^12/ })).toHaveText('12Bbm');
  await again.getByRole('button', { name: 'Re-analyse' }).click();
  await expect(again.getByRole('button', { name: 'Re-analyse' })).toBeEnabled({ timeout: 30_000 });
  await expect(again.getByTestId('an-sections').locator('li')).toHaveCount(before + 1);
  await expect(again).toContainText('2 corrections');

  // Learn offers the song form
  await page.goto(`/learn?song=${encodeURIComponent(SONG)}`);
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await page.getByLabel('Section size').selectOption('form');
  // the split-off bars 1–4 are the silent intro: song sections without notes get no practice section
  await expect(page.locator('.learn-sections .sec-name').first()).toContainText('Section 1 · E');
  await expect(page.locator('.learn-sections li')).toHaveCount(before);
  await page.getByLabel('Section size').selectOption('medium');

  // revert all restores the analysis
  await openInspector(page);
  const last = await analyse(page);
  await last.getByTestId('revert-all').click();
  await expect(last.locator('.chord-chip', { hasText: /^12/ })).not.toHaveText('12Bbm');
  await expect(last.getByTestId('an-sections').locator('li')).toHaveCount(before);
  await expect(page.locator('.learn-title')).toContainText('(automatic)');
});

test('Sutra coach: the suggestion explains itself and shows the evidence it used', async ({ page }) => {
  await page.goto(`/learn?song=${encodeURIComponent(SONG)}`);
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  const rec = page.getByTestId('recommendation');
  await expect(rec).toContainText('Watch it first');
  await rec.getByTestId('why').click();
  await expect(rec.getByTestId('evidence')).toContainText('attempts on this part');
});
