import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Spike S7 (offline storage) in a real browser: 10,000 attempt rows through the app's own
 * IndexedDB adapter, timed, then read back after a reload. Writes evidence/phase-0/s7-storage.json.
 */
test('S7: 10k attempt rows — write time, read time, survive reload', async ({ page, browserName }) => {
  test.setTimeout(180_000);
  await page.goto('/learn');
  await page.waitForFunction(() => (window as any).__learnStores?.results, null, { timeout: 30_000 });
  const write = await page.evaluate(async () => {
    const store = (window as any).__learnStores.results;
    const base = { songId: 'bench:s7', songTitle: 'S7', sectionIndex: 0, rangeKey: 'n0-9', mode: 'test', tempo: 0.8, durationSec: 12, accuracy: 0.9, timing: 0.85, offsetsMs: [3, -12, 20, 8, -4] };
    const each: number[] = [];
    const t0 = performance.now();
    for (let i = 0; i < 10_000; i++) {
      const a = performance.now();
      await store.add({ ...base, at: i });
      each.push(performance.now() - a);
    }
    const total = performance.now() - t0;
    each.sort((x, y) => x - y);
    return { total, mean: total / each.length, p50: each[5000], p95: each[9500], p99: each[9900], max: each[each.length - 1] };
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__learnStores?.results, null, { timeout: 30_000 });
  const read = await page.evaluate(async () => {
    const t0 = performance.now();
    const rows = await (window as any).__learnStores.results.list('bench:s7');
    return { ms: performance.now() - t0, count: rows.length, ordered: rows.every((r: { at: number }, i: number) => r.at === i) };
  });
  const result = { at: new Date().toISOString(), browser: `${browserName} (${process.env.PW_CHANNEL ?? 'bundled'})`, rows: 10_000, writeMs: write, readAllMs: read.ms, readCount: read.count, ordered: read.ordered };
  mkdirSync(path.resolve('evidence/phase-0'), { recursive: true });
  writeFileSync(path.resolve('evidence/phase-0/s7-storage.json'), JSON.stringify(result, null, 1) + '\n');
  expect(read.count).toBe(10_000);
  expect(read.ordered).toBe(true);
  expect(write.p95).toBeLessThan(5); // pass criterion: writes < 5 ms each
});

/**
 * L2.5: metronome clicks rendered offline (Tone.Offline, the app's click synth and schedule) land
 * within 1 ms of the beat grid across a tempo change, at full and reduced practice tempo.
 * Writes evidence/phase-L2/metronome-offline.json.
 */
test('L2.5: offline-rendered metronome clicks are within 1 ms of the beat grid', async ({ page }) => {
  await page.goto('/lab');
  await page.waitForFunction(() => (window as any).__labOfflineMetronome, null, { timeout: 30_000 });
  const results = [];
  for (const scale of [1, 0.6]) results.push(await page.evaluate((s) => (window as any).__labOfflineMetronome(s), scale));
  mkdirSync(path.resolve('evidence/phase-L2'), { recursive: true });
  writeFileSync(path.resolve('evidence/phase-L2/metronome-offline.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 1) + '\n');
  for (const r of results) {
    expect(r.clicks).toBe(32);
    expect(r.maxGridErrorMs).toBeLessThan(1);
    expect(r.maxOnsetErrorMs).toBeLessThan(1);
  }
});

/** P4.1: rebuilding every module (themes, labels, modes, views) frees what it allocated. */
test('P4.1: module dispose frees GPU resources (live counts return to baseline)', async ({ page }) => {
  await page.goto('/lab');
  await page.waitForFunction(() => (window as any).__labEngineContract, null, { timeout: 30_000 });
  const r = await page.evaluate(() => (window as any).__labEngineContract());
  expect(r.after.geometries).toBe(r.before.geometries);
  expect(r.after.textures).toBe(r.before.textures);
  for (const step of Object.values(r.steps) as { geometries: number; textures: number }[]) expect([step.geometries, step.textures]).toEqual([r.before.geometries, r.before.textures]);
  expect(r.modules.mode).toBe('learning');
  expect(r.modules.modules).toContain('notes');
});
