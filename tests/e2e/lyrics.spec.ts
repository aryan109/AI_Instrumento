import { test, expect, type Page } from '@playwright/test';

/**
 * C6.2: lyrics are imported (LRC or pasted text, after the rights note), edited, dragged onto a
 * bar, kept across a reload, shown as a karaoke line in Learn and offered in the video export.
 */
const SONG = 'example:jan gan man_piano_lead.mid';

async function openInspector(page: Page) {
  await page.goto(`/debug/timeline?song=${encodeURIComponent(SONG)}`);
  await expect(page.getByTestId('piano-roll')).toBeVisible({ timeout: 30_000 });
}

test('lyrics: rights note → LRC import → drag to a bar → reload → karaoke in Learn → export option', async ({ page }) => {
  test.slow();
  await openInspector(page);
  const panel = page.getByTestId('lyrics-panel');

  // the rights note must be confirmed first
  await panel.getByLabel('Import an LRC file').setInputFiles({ name: 'a.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:19.20]Jana gana mana') });
  await expect(panel).toContainText('confirm the note about lyrics rights');
  await panel.getByTestId('lyrics-rights').locator('input').check();

  const lrc = '[ti:Jana Gana Mana]\n[offset:+0]\n[00:19.20]<00:19.20>Jana <00:19.80>gana <00:20.40>mana\n[00:24.00]adhinayaka jaya he\n[00:31.20][00:52.00]Bharata bhagya vidhata\n';
  await panel.getByLabel('Import an LRC file').setInputFiles({ name: 'anthem.lrc', mimeType: 'text/plain', buffer: Buffer.from(lrc) });
  const lines = panel.getByTestId('lyric-lines').locator('li');
  await expect(lines).toHaveCount(4); // the multi-timestamp line appears twice
  await expect(lines.first()).toContainText('bar');
  await expect(page.getByTestId('lyric-chip')).toHaveCount(4);

  // drag the second line along the lyrics lane: it snaps to a bar's first beat
  const chip = page.locator('[data-testid=lyric-chip][data-line="adhinayaka jaya he"] rect');
  const box = (await chip.boundingBox())!;
  const before = await lines.nth(1).locator('.conf').innerText();
  await page.mouse.move(box.x + 5, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(lines.nth(1).locator('.conf')).not.toHaveText(before);
  await expect(lines.nth(1).locator('.conf')).toHaveText(/^bar \d+\.1$/);

  // edit a line; shift everything; all kept across a reload
  await lines.nth(0).getByRole('textbox').fill('Jana-gana-mana');
  await lines.nth(0).getByRole('textbox').blur();
  await page.reload();
  await expect(page.getByTestId('lyric-lines').locator('li')).toHaveCount(4, { timeout: 30_000 });
  await expect(page.getByTestId('lyric-lines').locator('li').first().getByRole('textbox')).toHaveValue('Jana-gana-mana');

  // Learn shows the karaoke line (with a toggle)
  await page.goto(`/learn?song=${encodeURIComponent(SONG)}`);
  await expect(page.getByTestId('karaoke')).toBeAttached({ timeout: 30_000 });
  await page.getByLabel('Lyrics').uncheck();
  await expect(page.getByTestId('karaoke')).toHaveCount(0);
  await page.getByLabel('Lyrics').check();

  // the Studio offers lyrics in the video, with the rights reminder
  await page.goto('/');
  await expect(page.getByTestId('export-lyrics')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('export-lyrics').locator('input').check();
  await expect(page.locator('.panel')).toContainText('may need permission from the rights holder');

  // clean up for other journeys
  await openInspector(page);
  await page.getByRole('button', { name: 'Remove lyrics' }).click();
  await expect(page.getByTestId('lyric-lines')).toHaveCount(0);
});

test('lyrics: paste plain text, then tap-sync stamps lines in order', async ({ page }) => {
  test.slow();
  await openInspector(page);
  const panel = page.getByTestId('lyrics-panel');
  await panel.getByTestId('lyrics-rights').locator('input').check();
  await panel.getByLabel('Paste lyrics').fill('one\ntwo\nthree');
  await panel.getByRole('button', { name: 'Add these lines' }).click();
  const lines = panel.getByTestId('lyric-lines').locator('li');
  await expect(lines).toHaveCount(3);
  await panel.getByTestId('tap-start').click();
  await page.waitForTimeout(600);
  await panel.getByTestId('tap').click();
  await page.waitForTimeout(400);
  await panel.getByTestId('tap').click();
  await page.waitForTimeout(400);
  await panel.getByTestId('tap').click();
  await expect(panel.getByTestId('tap-start')).toBeVisible(); // finished after the last line
  const at = await lines.locator('.conf').allInnerTexts();
  const ticks = at.map((s) => Number(s.replace('bar ', '').split('.')[0]) * 100 + Number(s.split('.')[1] ?? 1));
  expect([...ticks].sort((a, b) => a - b)).toEqual(ticks); // never reordered
  await page.getByRole('button', { name: 'Remove lyrics' }).click();
});
