import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * C6.1: a teacher builds a lesson (steps, instructions, rules), exports it as a file, imports it
 * again, and a student plays it in Learn with the lesson's steps, instructions and pass rules.
 */
test('lesson: create → edit → save → export → delete → import → play in Learn', async ({ page }) => {
  test.slow();
  await page.goto('/lessons');
  await page.getByLabel('New lesson from').selectOption({ label: 'jan gan man_piano_lead.mid (example)' });
  const steps = page.getByTestId('lesson-steps').locator('li');
  await expect(steps.first()).toBeVisible({ timeout: 30_000 });
  const n = await steps.count();

  await page.getByLabel('Lesson title').fill('Anthem — first lines');
  await page.getByLabel('Author').fill('Ms. Rao');
  await page.getByLabel('Title of step 1', { exact: true }).fill('Opening');
  await page.getByLabel('Instructions for step 1', { exact: true }).fill('Thumb on D♭. Count four before you start.');
  await page.getByLabel('Minimum right notes').fill('0.8');

  // a new step boundary from the piano roll (a note well inside step 2)
  const roll = page.getByTestId('lesson-roll');
  const target = await page.evaluate(() => {
    const rects = [...document.querySelectorAll('[data-testid=lesson-roll] rect.roll-note')] as SVGRectElement[];
    const starts = rects.map((r, i) => (r.classList.contains('step-start') ? i : -1)).filter((i) => i >= 0);
    return rects[starts[1] + 3].getAttribute('data-note-id');
  });
  await roll.locator(`rect[data-note-id="${target}"]`).click();
  await expect(steps).toHaveCount(n + 1);

  await page.getByTestId('save-lesson').click();
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await expect(page.getByTestId('lesson-list')).toContainText('Anthem — first lines');

  const download = page.waitForEvent('download');
  await page.getByTestId('export-lesson').click();
  const file = await (await download).path();
  const text = readFileSync(file!, 'utf8');
  expect(JSON.parse(text)).toMatchObject({ kind: 'keysutra-lesson', title: 'Anthem — first lines', mastery: { minAccuracy: 0.8 } });

  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByTestId('lesson-list')).not.toContainText('Anthem');
  await page.getByLabel('Import a lesson file').setInputFiles({ name: 'anthem.keysutra-lesson.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await expect(page.getByTestId('lesson-list')).toContainText('Anthem — first lines');
  await expect(steps).toHaveCount(n + 1);

  // a broken file is refused with a reason
  await page.getByLabel('Import a lesson file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"kind":"keysutra-lesson"}') });
  await expect(page.locator('.toast-inline.error')).toContainText('not valid');

  await page.getByRole('link', { name: 'Try it in Learn →' }).click();
  await expect(page.getByTestId('lesson-card')).toContainText('Anthem — first lines · by Ms. Rao', { timeout: 30_000 });
  await expect(page.getByTestId('lesson-instructions')).toHaveText('Thumb on D♭. Count four before you start.');
  await expect(page.locator('.learn-sections .sec-name').first()).toHaveText('1 · Opening');
  await expect(page.locator('.learn-sections li')).toHaveCount(n + 1);
  // the lesson's own pass rule is what the coach panel explains
  await expect(page.getByTestId('stage')).toContainText('80% right notes');
});
