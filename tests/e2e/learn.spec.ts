import { test, expect, type Page } from '@playwright/test';

/**
 * Learn page journeys (needs `npm run dev`: web on :3000 + analyzer on :8000).
 * Practise is driven with the real computer-keyboard mapping; Test uses the dev hook
 * `window.__learnRunner` to press at exact song times (keyboard timing in CI is not precise enough).
 */

const KEY_FOR_OFFSET: Record<number, string> = { 0: 'a', 1: 'w', 2: 's', 3: 'e', 4: 'd', 5: 'f', 6: 't', 7: 'g', 8: 'y', 9: 'h', 10: 'u', 11: 'j', 12: 'k', 13: 'o', 14: 'l', 15: 'p' };

async function openLearn(page: Page) {
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
}

async function chooseMode(page: Page, name: RegExp) {
  await page.locator('.mode-tabs button', { hasText: name }).click();
}

test('lists practice-sized sections for the example and the three modes', async ({ page }) => {
  await openLearn(page);
  const sections = page.locator('.learn-sections li');
  expect(await sections.count()).toBeGreaterThanOrEqual(8);
  for (const text of await sections.allInnerTexts()) {
    const notes = Number(/(\d+) notes/.exec(text)?.[1]);
    expect(notes).toBeGreaterThan(0); // no empty sections (KI-003)
  }
  await expect(page.locator('.mode-tabs button')).toHaveText(['1 · Learn', '2 · Practise', '3 · Test']);
  await expect(page.locator('.sheet .sheet-note')).toHaveCount(13);
});

test('practise waits for the right key and completes the section', async ({ page }) => {
  await openLearn(page);
  await chooseMode(page, /Practise/);
  await page.locator('.seg button', { hasText: '1×' }).click();
  await page.locator('.learn-controls .play').click();
  await expect(page.locator('.callout')).toHaveText(/Play /, { timeout: 10_000 });

  // a wrong key does not advance
  await page.keyboard.press('k');
  await expect(page.locator('.learn-side .stats')).toContainText('Wrong keys1');

  // play every awaited key with the computer keyboard
  // the music only waits at notes; between them it plays in real time, so loop on a deadline
  const deadline = Date.now() + 40_000;
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => {
      const r = (window as any).__learnRunner;
      return { state: r.wait?.state as string, awaiting: (r.wait?.awaiting ?? []) as number[] };
    });
    if (state.state === 'finished') break;
    for (const p of state.awaiting) await page.keyboard.press(KEY_FOR_OFFSET[p - 60]);
    await page.waitForTimeout(80);
  }
  await expect(page.locator('.callout')).toHaveText('Section complete', { timeout: 15_000 });
  await expect(page.locator('.result-card')).toContainText('Practised 12/13 first try');
  await expect(page.locator('.history li').first()).toContainText('practise');
});

test('test mode scores right, wrong and missed notes live and saves the result', async ({ page }) => {
  await openLearn(page);
  await chooseMode(page, /Test/);
  await page.locator('.learn-controls .play').click();
  await expect(page.locator('.callout')).toHaveText(/[1-4]/, { timeout: 5_000 });

  await page.evaluate(async () => {
    const run = (window as any).__learnRunner;
    const notes = run.d.notes as { start: number; pitch: number }[];
    const host = (t: number) => run.t0Host + ((t - run.t0Song) / run.d.tempo) * 1000;
    const plan: { at: number; pitch: number }[] = [];
    notes.forEach((n, i) => {
      if (i === 2) return; // missed
      plan.push({ at: host(n.start + 0.01), pitch: n.pitch });
      if (i === 6) plan.push({ at: host(n.start + 0.1), pitch: n.pitch + 7 }); // wrong key
    });
    plan.sort((a, b) => a.at - b.at);
    for (const p of plan) {
      const wait = p.at - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      run.press(p.pitch, p.at);
      run.release(p.pitch);
    }
  });

  await expect(page.locator('.callout')).toHaveText('Section complete', { timeout: 15_000 });
  await expect(page.locator('.live-score')).toHaveText('12 right · 1 wrong · 1 missed');
  await expect(page.locator('.rt-note.missed')).toHaveCount(1);
  await expect(page.locator('.rt-wrong')).toHaveCount(1);
  await expect(page.locator('.sheet-wrong')).toHaveCount(1);
  await expect(page.locator('.result-card')).toContainText('Test: 86%'); // 12 / (13 + 1)
  await expect(page.locator('.learn-sections li').first()).toContainText('86%');
});

test('results survive a reload (IndexedDB)', async ({ page }) => {
  await openLearn(page);
  await chooseMode(page, /Practise/);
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
  await page.reload();
  await expect(page.locator('.history li')).toHaveCount(1, { timeout: 30_000 });
  await expect(page.locator('.learn-sections li').first()).toContainText('✓');
});

test('learn mode plays a section and finishes after the chosen repeats', async ({ page }) => {
  test.slow(); // loads the piano samples
  await openLearn(page);
  await page.locator('.seg button', { hasText: '1×' }).click();
  await page.locator('.tempo input').fill('1.25');
  await page.locator('.learn-controls .play').click();
  await expect(page.locator('.pass')).toHaveText('Pass 1 of 1', { timeout: 30_000 });
  await expect(page.locator('.callout')).toHaveText('Done', { timeout: 30_000 });
  await expect(page.locator('.history li').first()).toContainText('learn');
});
