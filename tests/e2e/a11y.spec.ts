import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * R7 accessibility: every page passes axe-core's WCAG 2.0/2.1 A and AA rules. (Keyboard-only and
 * screen-reader passes are manual: OWNER_TEST_GUIDE Session K.)
 */
const PAGES: { path: string; ready: (p: Page) => Promise<unknown> }[] = [
  { path: '/', ready: (p) => expect(p.locator('.topbar')).toBeVisible({ timeout: 30_000 }) },
  { path: '/learn', ready: (p) => expect(p.locator('.learn-sections li').first()).toBeVisible({ timeout: 30_000 }) },
  { path: '/library', ready: (p) => expect(p.locator('.library')).toBeVisible() },
  { path: '/results?song=example%3Ajan%20gan%20man_piano_lead.mid', ready: (p) => expect(p.locator('h1, h2, h3').first()).toBeVisible({ timeout: 30_000 }) },
  { path: '/lessons', ready: (p) => expect(p.getByTestId('lesson-list')).toBeVisible() },
  { path: '/media', ready: (p) => expect(p.getByTestId('media-list')).toBeVisible() },
  { path: '/sync', ready: (p) => expect(p.getByTestId('inventory')).toBeVisible() },
  { path: '/privacy', ready: (p) => expect(p.getByTestId('licences')).toBeVisible() },
  { path: '/insights', ready: (p) => expect(p.getByTestId('insights')).toBeVisible() },
  { path: '/teach', ready: (p) => expect(p.getByTestId('teach-email')).toBeVisible() },
  { path: '/compose?song=' + encodeURIComponent('example:jan gan man_piano_lead.mid'), ready: (p) => expect(p.getByTestId('tab-sheet')).toBeVisible({ timeout: 60_000 }) },
  { path: '/perform', ready: (p) => expect(p.locator('canvas').first()).toBeAttached({ timeout: 30_000 }) },
  { path: '/debug/timeline?song=example%3Ajan%20gan%20man_piano_lead.mid', ready: (p) => expect(p.getByTestId('piano-roll')).toBeVisible({ timeout: 30_000 }) },
];

for (const pg of PAGES)
  test(`a11y: ${pg.path.split('?')[0]} has no WCAG A/AA violations`, async ({ page }) => {
    await page.goto(pg.path);
    await pg.ready(page);
    await page.waitForTimeout(500);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const summary = r.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length}× — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
    expect(summary, summary.join('\n')).toEqual([]);
  });
