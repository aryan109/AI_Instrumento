import { test, expect, type Page } from '@playwright/test';

/** §14 metrics, X7 privacy and R7 motion / colour checks in the browser */

async function practiseOnce(page: Page) {
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('.mode-tabs button', { hasText: /Practise/ }).click();
  await page.locator('.seg button', { hasText: '1×' }).click();
  await page.locator('.learn-controls .play').click();
  await page.evaluate(async () => {
    const r = (window as any).__learnRunner;
    for (let i = 0; i < 400 && r.wait?.state !== 'finished'; i++) {
      for (const p of r.wait?.awaiting ?? []) r.press(p, performance.now());
      await new Promise((res) => setTimeout(res, 40));
    }
  });
  await expect(page.locator('.history li')).toHaveCount(1, { timeout: 15_000 });
}

test('metrics: events are recorded on the device and shown in Insights; opting out stops recording', async ({ page }) => {
  test.slow();
  const remote: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['localhost', '127.0.0.1'].includes(u.hostname) && !u.hostname.endsWith('tonejs.github.io') && u.protocol.startsWith('http')) remote.push(r.url());
  });
  await practiseOnce(page);
  await page.goto('/insights');
  await expect(page.getByTestId('metrics-count')).toHaveText(/[2-9]\d* events recorded|\d{2,} events recorded/);
  await expect(page.getByTestId('insights')).toContainText('Practice sessions');
  const before = await page.getByTestId('metrics-count').innerText();

  await page.getByTestId('metrics-toggle').uncheck();
  await practiseOnce(page);
  await page.goto('/insights');
  await expect(page.getByTestId('metrics-count')).toHaveText(before); // nothing new while off
  expect(remote, remote.join('\n')).toEqual([]); // and nothing left this computer (piano samples aside)
  await page.getByRole('button', { name: 'Delete recorded events' }).click();
  await expect(page.getByTestId('metrics-count')).toHaveText('0 events recorded');
});

test('reduced motion: follows the system setting, and the in-app choice overrides it', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__learnEngine?.reducedMotion)).toBe(true);
  await page.goto('/privacy');
  await page.getByTestId('motion-pref').selectOption('full');
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__learnEngine?.reducedMotion)).toBe(false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/privacy');
  await page.getByTestId('motion-pref').selectOption('reduce');
  await page.goto('/learn');
  await expect.poll(() => page.evaluate(() => (window as any).__learnEngine?.reducedMotion), { timeout: 30_000 }).toBe(true);
});

test('privacy page: inventory, rights, licences with the Salamander attribution; delete everything on this device', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByTestId('privacy-inventory')).toContainText('Recordings');
  await expect(page.getByTestId('privacy-inventory')).toContainText('Analytics, advertising or tracking');
  await expect(page.getByTestId('licences')).toContainText('Salamander Grand Piano');
  await expect(page.getByTestId('licences')).toContainText('CC-BY 3.0');
  await page.locator('#feedback').fill('The tempo slider is hard to grab');
  const dl = page.waitForEvent('download');
  await page.getByTestId('feedback-report').click();
  expect((await dl).suggestedFilename()).toMatch(/^keysutra-feedback-\d+\.json$/);
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('wipe-device').click();
  await expect(page.getByTestId('wiped')).toBeVisible();
});
