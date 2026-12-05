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

async function setTempo(page: Page, value: number) {
  await page.locator('.tempo input').fill(String(value));
}

async function chooseMode(page: Page, name: RegExp) {
  await page.locator('.mode-tabs button', { hasText: name }).click();
}

test('lists practice-sized sections for the example and the four modes', async ({ page }) => {
  await openLearn(page);
  const sections = page.locator('.learn-sections li');
  expect(await sections.count()).toBeGreaterThanOrEqual(8);
  for (const text of await sections.allInnerTexts()) {
    const notes = Number(/(\d+) notes/.exec(text)?.[1]);
    expect(notes).toBeGreaterThan(0); // no empty sections (KI-003)
  }
  await expect(page.locator('.mode-tabs button')).toHaveText(['1 · Learn', '2 · Practise', '3 · Test', '4 · Rhythm']);
  // sheet music is hidden by default (the stage is the notation); one button shows standard notation (VexFlow)
  await expect(page.locator('.rhythm-sheet')).toHaveCount(0);
  await page.getByTestId('notation-toggle').click();
  await expect(page.locator('.rhythm-sheet svg .vf-stavenote').first()).toBeVisible({ timeout: 15_000 });
  // the proportional time strip on request
  await page.getByLabel('Sheet music style').selectOption('strip');
  await expect(page.locator('.sheet .sheet-note')).toHaveCount(13);
});

test('section size changes how many notes each section holds', async ({ page }) => {
  await openLearn(page);
  const count = async (size: string) => {
    await page.getByLabel('Section size').selectOption(size);
    return page.locator('.learn-sections li').count();
  };
  const small = await count('small');
  const medium = await count('medium');
  const large = await count('large');
  expect(small).toBeGreaterThan(medium);
  expect(medium).toBeGreaterThan(large);
  for (const text of await page.locator('.learn-sections li').allInnerTexts()) expect(Number(/(\d+) notes/.exec(text)?.[1])).toBeGreaterThan(0);
  // the choice is remembered
  await page.reload();
  await expect(page.getByLabel('Section size')).toHaveValue('large', { timeout: 30_000 });
});

test('bracketed plan: 1, 2, 1–2, 3, 2–3, 1–3 … and Test works on a joined range', async ({ page }) => {
  await openLearn(page);
  await page.getByRole('tab', { name: 'Bracketed' }).click();
  const steps = page.locator('.steps li .sec-name');
  await expect(steps.nth(5)).toBeVisible();
  const first = (await steps.allInnerTexts()).slice(0, 7).map((t) => t.replace(/^\d+\s*/, '').trim());
  expect(first).toEqual(['New · Section 1', 'New · Section 2', 'Join · Sections 1–2', 'New · Section 3', 'Join · Sections 2–3', 'Build up · Sections 1–3', 'New · Section 4']);

  // without pairwise joins: 1, 2, 1–2, 3, 1–3
  await page.getByLabel('Join each new section to the one before').uncheck();
  const noJoin = (await steps.allInnerTexts()).slice(0, 5).map((t) => t.replace(/^\d+\s*/, '').trim());
  expect(noJoin).toEqual(['New · Section 1', 'New · Section 2', 'Build up · Sections 1–2', 'New · Section 3', 'Build up · Sections 1–3']);
  await page.getByLabel('Join each new section to the one before').check();

  // play "Sections 1–3" in Test mode, every note on time
  await page.locator('.steps button', { hasText: 'Build up · Sections 1–3' }).click();
  await chooseMode(page, /Test/);
  await setTempo(page, 1);
  const total = await page.evaluate(() => (window as any).__learnRunner.d.notes.length as number);
  expect(total).toBeGreaterThan(20);
  await page.locator('.learn-controls .play').click();
  await expect(page.locator('.callout')).toHaveText(/[1-4]/, { timeout: 5_000 });
  await page.evaluate(async () => {
    const run = (window as any).__learnRunner;
    const host = (t: number) => run.t0Host + ((t - run.t0Song) / run.d.tempo) * 1000;
    for (const n of run.d.notes as { start: number; pitch: number }[]) {
      const at = host(n.start + 0.01);
      const wait = at - performance.now();
      if (wait > 0) await new Promise((res) => setTimeout(res, wait));
      run.press(n.pitch, at);
      run.release(n.pitch);
    }
  });
  await expect(page.locator('.callout')).toHaveText('Section complete', { timeout: 30_000 });
  await expect(page.locator('.result-card')).toContainText('Test: 100%');
  await expect(page.locator('.result-card button')).toHaveText('Next step: New · Section 4 →');
  // the score belongs to the range, not to section 1 alone
  await expect(page.locator('.steps button', { hasText: 'Build up · Sections 1–3' })).toContainText('100%');
  await expect(page.locator('.steps button').first()).toContainText('New · Section 1');
  await expect(page.locator('.steps button').first()).not.toContainText('100%');
});

test('shows a loading indicator until the piano sounds are ready', async ({ page }) => {
  test.slow();
  // hold the sample downloads so the loading state is observable
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route('**/salamander/**', async (route) => {
    await gate;
    await route.continue();
  });
  await openLearn(page);
  const status = page.getByTestId('piano-status');
  await expect(status).toContainText('Loading piano sounds');
  await page.keyboard.press('a'); // pressed before samples arrive: scored, and the banner says so
  await expect(status).toContainText('being scored');
  release();
  await expect(status).toBeHidden({ timeout: 60_000 });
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
  // the sheet music is hidden by default; shown, it marks the wrong key too
  await page.getByTestId('notation-toggle').click();
  await expect(page.locator('.sheet-wrong')).toHaveCount(1);
  await expect(page.locator('.result-card')).toContainText('Test: 86%'); // 12 / (13 + 1)
  await expect(page.locator('.learn-sections li').first()).toContainText('86%');
});

test('results survive a reload (IndexedDB)', async ({ page }) => {
  test.slow(); // plays a whole section in Practise mode, then reloads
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

test('the example songs ship with the app: Learn opens them with the analyzer unreachable', async ({ page }) => {
  await page.route('**/api/analyzer/**', (r) => r.abort());
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.learn-top')).toContainText('131 notes');
  await page.goto('/library');
  await expect(page.locator('.song-row', { hasText: 'jan gan man_piano_lead' })).toBeVisible();
});

test('tempo changes while Learn plays: no restart, the new tempo starts on a bar line; locked in a Test', async ({ page }) => {
  test.slow();
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  await page.locator('.seg button', { hasText: '∞' }).click();
  await page.locator('.learn-controls .play').click();
  await expect.poll(() => page.evaluate(() => (window as any).__learnRunner?.state)).toBe('running');
  const slider = page.getByTestId('tempo-slider');
  await expect(slider).toBeEnabled();
  const before = await page.evaluate(() => {
    const r = (window as any).__learnRunner;
    (window as any).__sameRunner = r;
    return r.d.player.playbackRate;
  });
  await slider.fill('0.9');
  // the same runner keeps playing, and within a bar or two it plays at 90 %
  await expect.poll(() => page.evaluate(() => (window as any).__learnRunner.d.player.playbackRate), { timeout: 15_000 }).toBeCloseTo(0.9, 5);
  expect(before).not.toBeCloseTo(0.9, 5);
  expect(await page.evaluate(() => (window as any).__learnRunner === (window as any).__sameRunner && (window as any).__learnRunner.state === 'running')).toBe(true);
  await page.locator('.learn-controls .play').click(); // stop
  await page.locator('.mode-tabs button', { hasText: /Test/ }).click();
  await page.locator('.learn-controls .play').click();
  await expect.poll(() => page.evaluate(() => (window as any).__learnRunner?.state)).not.toBe('idle');
  await expect(slider).toBeDisabled();
});

test('a slower tempo never changes pitch: the same frequencies, only longer notes', async ({ page }) => {
  test.slow();
  await page.goto('/learn');
  await expect(page.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 });
  const run = async (rate: number) =>
    page.evaluate(async (rate) => {
      const player = (window as any).__learnRunner.d.player;
      await player.init();
      const sampler = player.chain.sampler;
      const real = sampler.triggerAttackRelease.bind(sampler);
      const got: [number, number][] = [];
      sampler.triggerAttackRelease = (f: number, d: number, t: number, v: number) => (got.push([Math.round(f * 1000) / 1000, d]), real(f, d, t, v));
      player.setRate(rate);
      player.seek(player.notes[0].start - 0.05);
      await player.play();
      await new Promise((r) => setTimeout(r, 1600 / rate));
      player.pause();
      sampler.triggerAttackRelease = real;
      return got.slice(0, 4);
    }, rate);
  const full = await run(1);
  const half = await run(0.5);
  expect(full.length).toBeGreaterThanOrEqual(3);
  for (let i = 0; i < Math.min(full.length, half.length); i++) {
    expect(half[i][0]).toBe(full[i][0]); // same pitch
    expect(half[i][1]).toBeCloseTo(full[i][1] * 2, 3); // twice as long
  }
});
