import { test, expect, type Browser, type Page } from '@playwright/test';

/**
 * X6 in the browser: a teacher (one browser profile) makes a course from a lesson, shares it,
 * creates a class; a student (another profile) joins with the code, sharing progress, adds the
 * lessons, practises, sends progress; the teacher sees it — and nothing once sharing is off.
 * Needs the local API (`npm run dev:api`, port 8100).
 */
const API = 'http://127.0.0.1:8100';
const stamp = Date.now();

async function person(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/teach');
  await page.getByTestId('teach-email').fill(email);
  await expect(page.getByTestId('teach-signin')).toBeDisabled(); // the age / parent confirmation first
  await page.getByTestId('teach-age').check();
  await page.getByTestId('teach-signin').click();
  await expect(page.getByRole('tab', { name: 'I teach' })).toBeVisible({ timeout: 20_000 });
  return page;
}

test.beforeAll(async ({ request }) => {
  const ok = await request.get(`${API}/health`).then((r) => r.ok(), () => false);
  test.skip(!ok, 'the local API is not running (npm run dev:api)');
});

test('a class: course, share link, join code, consented progress on the dashboard', async ({ browser }) => {
  test.slow();
  const teacher = await person(browser, `teacher-${stamp}@example.com`);
  // a lesson on the teacher's device
  await teacher.goto('/lessons');
  await teacher.getByLabel('New lesson from').selectOption({ label: 'jan gan man_piano_lead.mid (example)' });
  await expect(teacher.getByTestId('lesson-steps').locator('li').first()).toBeVisible({ timeout: 30_000 });
  await teacher.getByLabel('Lesson title').fill('Anthem — opening');
  await teacher.getByTestId('save-lesson').click();
  await expect(teacher.getByText('Saved on this device')).toBeVisible();

  await teacher.goto('/teach');
  await teacher.getByTestId('tab-teach').click();
  await teacher.getByTestId('teacher-name').fill('Ms Rao');
  await teacher.getByTestId('save-profile').click();
  await teacher.getByTestId('course-title').fill('Anthem course');
  await teacher.getByLabel('Anthem — opening').check();
  await teacher.getByTestId('create-course').click();
  await expect(teacher.getByTestId('course-row')).toContainText('Anthem course');
  await teacher.getByTestId('publish').click();
  const link = await teacher.getByTestId('share-link').inputValue();
  expect(link).toMatch(/\/teach\?shared=/);
  await teacher.getByTestId('class-name').fill('Tuesday group');
  await teacher.getByTestId('create-class').click();
  const code = (await teacher.getByTestId('class-code').innerText()).trim();
  await teacher.getByTestId('assign-course').selectOption({ label: 'Anthem course' });
  await expect(teacher.getByTestId('class-row')).toContainText('Anthem course');

  // the share link works for anyone (a fresh profile, not signed in)
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await expect(visitor.getByTestId('shared-course')).toContainText('A course by Ms Rao');

  // the student joins, sharing progress
  const student = await person(browser, `student-${stamp}@example.com`);
  await student.getByTestId('join-code').fill(code);
  await student.getByTestId('join-name').fill('Asha');
  await student.getByTestId('join-share').check();
  await student.getByTestId('join').click();
  await expect(student.getByTestId('my-class')).toContainText('Tuesday group');
  await student.getByTestId('keep-course').click();
  await expect(student.getByRole('link', { name: 'Practise' })).toBeVisible();
  await student.getByTestId('send-progress').click();
  await expect(student.getByRole('status')).toContainText('Sent your progress on 1 lesson');

  // the teacher sees Asha's (empty so far) progress
  await teacher.getByTestId('open-dashboard').click();
  await expect(teacher.getByTestId('dashboard')).toContainText('Asha');
  await expect(teacher.getByTestId('dashboard')).toContainText('0/0');
  // Asha stops sharing: the teacher sees "not shared"
  await student.getByTestId('my-share').uncheck();
  await expect(student.getByTestId('send-progress')).toBeDisabled();
  await teacher.getByTestId('open-dashboard').click();
  await expect(teacher.getByTestId('dashboard')).toContainText('not shared');
});
