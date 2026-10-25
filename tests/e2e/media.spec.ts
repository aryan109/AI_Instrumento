import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';

/**
 * C6.4: audio / video import. Formats (mp3, wav, m4a, mp4) decode in the browser with the right
 * duration and a waveform; sections, the tap-tempo grid and the alignment to a song persist.
 */
const FIX = (ext: string) => path.resolve(process.cwd(), `fixtures/media/tone_3s.${ext}`);

async function importFile(page: Page, ext: string) {
  await page.getByLabel('Import audio or video').setInputFiles(FIX(ext));
  await expect(page.getByTestId('media-list')).toContainText(`tone_3s.${ext}`, { timeout: 20_000 });
}

/** move the playhead of the media element (scripted: the test cannot listen) */
const seek = (page: Page, t: number) =>
  page.getByTestId('media-el').evaluate(async (el: HTMLMediaElement, t) => {
    if (el.readyState < 1) await new Promise((r) => el.addEventListener('loadedmetadata', r, { once: true }));
    el.currentTime = t;
    await new Promise((r) => el.addEventListener('seeked', r, { once: true }));
  }, t);

for (const ext of ['wav', 'mp3', 'm4a', 'mp4'])
  test(`format support: ${ext} decodes, waveform matches the duration`, async ({ page }) => {
    await page.goto('/media');
    await importFile(page, ext);
    const wave = page.getByTestId('waveform');
    await expect(wave).toHaveAttribute('data-buckets', '1200');
    const d = Number(await wave.getAttribute('data-duration'));
    expect(Math.abs(d - 3)).toBeLessThan(0.08); // MP3 decoders add a few ms of padding
    if (ext === 'mp4') await expect(page.locator('video[data-testid=media-el]')).toBeAttached();
    else await expect(page.locator('audio[data-testid=media-el]')).toBeAttached();
  });

test('sections, tap-tempo grid and song alignment persist across a reload', async ({ page }) => {
  test.slow();
  await page.goto('/media');
  await importFile(page, 'wav');

  // sections at 1.0 s and 2.0 s
  await seek(page, 1);
  await page.getByTestId('mark-section').click();
  await seek(page, 2);
  await page.getByTestId('mark-section').click();
  await expect(page.getByTestId('media-sections').locator('li')).toHaveCount(2);

  // tap on the clicks at 0.5, 1.0, 1.5, 2.0 s → 120 BPM; bar 1 at 0.5 s
  for (const t of [0.5, 1.0, 1.5, 2.0]) {
    await seek(page, t);
    await page.getByTestId('tap-tempo').click();
  }
  await expect(page.getByTestId('tap-result')).toContainText('120.0 BPM');
  await seek(page, 0.5);
  await page.getByTestId('set-bar-one').click();
  await expect(page.getByTestId('grid')).toContainText('120.0 BPM, bar 1 at 0:00.5');

  // align to the example song: its first note is at 1.0 s of the recording
  await page.getByLabel('Song to align with').selectOption('example:jan gan man_piano_lead.mid');
  await expect(page.getByTestId('anchor-first')).toBeVisible({ timeout: 20_000 });
  await seek(page, 1);
  await page.getByTestId('anchor-first').click();
  const aligned = await page.getByTestId('alignment').innerText();
  expect(aligned).toMatch(/Song time 0 at -18\.\d{3} s of the recording · speed ×1\.000/);

  await page.reload();
  await page.getByTestId('media-list').getByRole('button', { name: /tone_3s\.wav/ }).click();
  await expect(page.getByTestId('media-sections').locator('li')).toHaveCount(2);
  await expect(page.getByTestId('grid')).toContainText('120.0 BPM');
  await expect(page.getByTestId('alignment')).toHaveText(aligned);
  await expect(page.getByTestId('media-list')).toContainText('aligned');
});

test('unsupported files are refused with a reason', async ({ page }) => {
  await page.goto('/media');
  await page.getByLabel('Import audio or video').setInputFiles({ name: 'notes.mid', mimeType: 'audio/midi', buffer: Buffer.from('MThd') });
  await expect(page.locator('.toast-inline.error')).toContainText('not supported');
});

test('draft notes from a recording of one melody line: a draft song, labelled as such', async ({ page }) => {
  test.slow();
  await page.goto('/media');
  await page.getByLabel('Import audio or video').setInputFiles(path.resolve(process.cwd(), 'fixtures/media/melody_12.wav'));
  await expect(page.getByTestId('media-list')).toContainText('melody_12.wav', { timeout: 20_000 });
  await page.getByTestId('media-list').getByRole('button', { name: /melody_12\.wav/ }).click();
  await page.getByTestId('draft-notes').getByRole('button', { name: 'Draft the notes' }).click();
  const status = page.getByTestId('draft-notes').getByRole('status');
  await expect(status).toContainText(/1[0-4] notes, saved as/, { timeout: 60_000 });
  await expect(status).toContainText('a draft');
  await status.getByRole('link').click();
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
});

test('draft notes of a piano recording with chords (polyphonic mode)', async ({ page }) => {
  test.slow();
  await page.goto('/media');
  await page.getByLabel('Import audio or video').setInputFiles(path.resolve(process.cwd(), 'fixtures/media/melody_12.wav'));
  await page.getByTestId('media-list').getByRole('button', { name: /melody_12\.wav/ }).first().click();
  await page.getByTestId('draft-mode').selectOption('piano');
  await page.getByTestId('draft-notes').getByRole('button', { name: 'Draft the notes' }).click();
  await expect(page.getByTestId('draft-notes').getByRole('status')).toContainText(/\d+ notes, saved as/, { timeout: 90_000 });
});
