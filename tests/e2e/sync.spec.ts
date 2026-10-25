import { test, expect, type Browser, type Page } from '@playwright/test';

/**
 * X4 + X7 in the browser: two devices (two separate browser profiles) sync through the local API
 * (`npm run dev:api`, port 8100). Opt-in with consent, a lesson made on one device appears on the
 * other, conflicting edits are both kept, and the account's server data can be deleted.
 */
const API = 'http://127.0.0.1:8100';
const email = `learner-${Date.now()}@example.com`;

async function device(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext();
  return ctx.newPage();
}

async function turnOn(page: Page) {
  await page.goto('/sync');
  await expect(page.getByTestId('inventory')).toContainText('Recordings');
  await page.getByLabel('E-mail').fill(email);
  await expect(page.getByTestId('sync-on')).toBeDisabled(); // consent first
  await page.getByLabel('I agree to sync').check();
  await expect(page.getByTestId('sync-on')).toBeDisabled(); // and the age / parent confirmation
  await page.getByLabel('I am 16 or older, or a parent agreed').check();
  await page.getByTestId('sync-on').click();
  await expect(page.getByTestId('sync-on-panel')).toBeVisible({ timeout: 20_000 });
}

async function syncNow(page: Page) {
  await page.goto('/sync');
  await page.getByTestId('sync-now').click();
  await expect(page.getByTestId('sync-msg')).toContainText('Synced', { timeout: 20_000 });
}

async function editLessonTitle(page: Page, title: string) {
  await page.goto('/lessons');
  await page.getByTestId('lesson-list').getByRole('button').first().click();
  await page.getByLabel('Lesson title').fill(title);
  await page.getByTestId('save-lesson').click();
  await expect(page.getByText('Saved on this device')).toBeVisible();
}

test.beforeAll(async ({ request }) => {
  const ok = await request.get(`${API}/health`).then((r) => r.ok(), () => false);
  test.skip(!ok, 'the local sync server is not running (npm run dev:api)');
});

test('two devices: a lesson syncs, a conflict keeps both, server data can be deleted', async ({ browser }) => {
  test.slow();
  const a = await device(browser);
  const b = await device(browser);

  // device A: turn sync on, make a lesson, sync
  await turnOn(a);
  await a.goto('/lessons');
  await a.getByLabel('New lesson from').selectOption({ label: 'jan gan man_piano_lead.mid (example)' });
  await expect(a.getByTestId('lesson-steps').locator('li').first()).toBeVisible({ timeout: 30_000 });
  await a.getByLabel('Lesson title').fill('Anthem — synced');
  await a.getByTestId('save-lesson').click();
  await syncNow(a);
  await expect(a.getByTestId('sync-status')).toContainText('0 changes not yet synced');

  // device B: same account → the lesson arrives
  await turnOn(b);
  await b.goto('/lessons');
  await expect(b.getByTestId('lesson-list')).toContainText('Anthem — synced', { timeout: 20_000 });

  // both edit the same lesson offline-style, A syncs first → B gets a conflict
  await editLessonTitle(a, 'Edited on A');
  await editLessonTitle(b, 'Edited on B');
  await syncNow(a);
  await b.goto('/sync');
  await b.getByTestId('sync-now').click();
  const conflicts = b.getByTestId('conflicts').locator('li');
  await expect(conflicts).toHaveCount(1, { timeout: 20_000 });
  await expect(conflicts.first()).toContainText('“Edited on B”');
  await expect(conflicts.first()).toContainText('“Edited on A”');
  await conflicts.first().getByRole('button', { name: 'keep both' }).click();
  await expect(b.getByTestId('conflicts')).toHaveCount(0, { timeout: 20_000 });
  await b.goto('/lessons');
  await expect(b.getByTestId('lesson-list')).toContainText('Edited on A');
  await expect(b.getByTestId('lesson-list')).toContainText('Edited on B (other device)');
  await syncNow(a);
  await a.goto('/lessons');
  await expect(a.getByTestId('lesson-list')).toContainText('Edited on B (other device)');

  // the Learn header shows the sync state
  await a.goto('/learn');
  await expect(a.getByTestId('sync-badge')).toHaveText(/Synced|Sync:/, { timeout: 30_000 });

  // X7: delete the account's data on the server
  await a.goto('/sync');
  a.once('dialog', (d) => void d.accept());
  await a.getByTestId('delete-cloud').click();
  await expect(a.getByTestId('sync-off')).toBeVisible();
  await expect(a.getByTestId('sync-msg')).toContainText('deleted');
  // the device keeps its own lessons
  await a.goto('/lessons');
  await expect(a.getByTestId('lesson-list')).toContainText('Edited on A');
});
