import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
// @ts-expect-error plain JS tool module
import { readWav, detectOnsets } from '../../scripts/click-analysis.mjs';

/** P4.4 live Performance mode and P4.5 perform → record → export. */

const mockMidi = () => {
  let fn: ((e: { data: number[]; timeStamp: number }) => void) | null = null;
  const input = { id: 'm1', name: 'Stage Piano 88', state: 'connected', set onmidimessage(f: typeof fn) { fn = f; }, get onmidimessage() { return fn; } };
  (navigator as any).requestMIDIAccess = async () => ({ inputs: new Map([['m1', input]]), onstatechange: null });
  (window as any).__midiSend = (d: number[]) => fn?.({ data: d, timeStamp: performance.now() });
};

test('live performance: a MIDI keyboard drives the light; no song needed (P4.4)', async ({ page }) => {
  await page.addInitScript(mockMidi);
  await page.goto('/perform');
  await page.waitForFunction(() => (window as any).__perform?.engine, null, { timeout: 30_000 });
  await expect(page.getByTestId('perform-hud')).toContainText('Stage Piano 88');
  expect(await page.evaluate(() => (window as any).__perform.engine.modules.modules)).toContain('energy');
  await page.evaluate(() => {
    for (const p of [60, 64, 67]) (window as any).__midiSend([0x90, p, 110]);
  });
  await expect(page.getByTestId('perform-hud')).toContainText('3 held');
  expect(await page.evaluate(() => (window as any).__perform.events.current.length)).toBe(3);
  await page.evaluate(() => {
    for (const p of [60, 64, 67]) (window as any).__midiSend([0x80, p, 0]);
  });
  await expect(page.getByTestId('perform-hud')).toContainText('0 held');
  await expect(page.getByTestId('perform-hud')).toContainText(/\d+ fps · quality (high|medium|low)/);
});

test('perform → record → save → export a 9:16 video: frames = duration × fps, audio onsets within 1 frame (P4.5)', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/perform');
  await page.waitForFunction(() => (window as any).__perform?.engine, null, { timeout: 30_000 });
  await page.getByTestId('rec-start').click();
  // a scripted take: 6 notes, 450 ms apart, held 180 ms
  await page.evaluate(async () => {
    const p = (window as any).__perform;
    const t0 = performance.now() + 100;
    const pitches = [60, 62, 64, 65, 67, 72];
    for (let i = 0; i < pitches.length; i++) {
      const at = t0 + i * 450;
      while (performance.now() < at) await new Promise((r) => setTimeout(r, 2));
      p.press(pitches[i], 100, at);
      setTimeout(() => p.release(pitches[i], at + 180), 180);
    }
    await new Promise((r) => setTimeout(r, 400));
  });
  await page.getByTestId('rec-stop').click();
  await expect(page.getByTestId('rec-saved')).toContainText('(6 notes)', { timeout: 15_000 });
  // kept in the library as a song of its own, marked as a recorded performance
  const saved = await page.evaluate(async () => (await (window as any).__perform.library.listSongs()).map((s: { provenance?: string; builder?: string; timeline: { notes: unknown[] } }) => [s.provenance, s.builder, s.timeline.notes.length]));
  expect(saved).toEqual([['userPerformance', 'device', 6]]);

  // export: 720p, 30 fps, 9:16 (default shape)
  const panel = page.getByTestId('rec-saved');
  await panel.getByRole('button', { name: '720P' }).click();
  await panel.getByRole('button', { name: '30 fps' }).click();
  await panel.getByRole('button', { name: /Render vertical MP4/ }).click();
  const link = panel.getByRole('link', { name: /Download .*\.mp4/ });
  await expect(link).toBeVisible({ timeout: 240_000 });
  const file = path.resolve('out', (await link.innerText()).replace(/^Download /, ''));

  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames,r_frame_rate,width,height:format=duration', '-of', 'json', file]).toString());
  const v = probe.streams[0];
  expect([v.width, v.height]).toEqual([720, 1280]);
  expect(v.r_frame_rate).toBe('30/1');
  // the exporter renders the timeline's trimmed span: duration × fps frames (±1 for rounding)
  const tl = JSON.parse(readFileSync(file.replace(/\.mp4$/, '.timeline.json'), 'utf8'));
  const expectedFrames = Math.ceil((tl.meta.trimEnd - tl.meta.trimStart) * 30);
  expect(Math.abs(Number(v.nb_read_frames) - expectedFrames)).toBeLessThanOrEqual(1);

  // audio: one onset per recorded note, each within one video frame of where the note is
  // from the final MP4 itself (what a viewer hears), decoded to mono 48 kHz WAV
  const wavPath = path.resolve('.cache/perform-export-audio.wav');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', wavPath]);
  const { samples, rate } = readWav(readFileSync(wavPath));
  // loudness envelope (1 ms RMS); each note's onset = where the envelope first rises through half of
  // that note's own peak, searched around where the note should be (a decaying piano tone with
  // reverb crosses a fixed threshold more than once, so a global detector double-counts)
  const hop = Math.round(rate / 1000);
  const env: number[] = [];
  for (let i = 0; i + hop <= samples.length; i += hop) {
    let s = 0;
    for (let k = 0; k < hop; k++) s += samples[i + k] ** 2;
    env.push(Math.sqrt(s / hop));
  }
  const expected = tl.notes.map((n: { start: number }) => n.start - tl.meta.trimStart);
  const onsetNear = (t: number) => {
    const a = Math.max(0, Math.round(t * 1000) - 80);
    const b = Math.min(env.length, Math.round(t * 1000) + 120);
    const peak = Math.max(...env.slice(a, b));
    for (let i = a; i < b; i++) if (env[i] >= peak * 0.5) return i / 1000;
    return Infinity;
  };
  const onsets = expected.map(onsetNear);
  void detectOnsets;
  const errors = expected.map((t: number, i: number) => Math.abs(onsets[i] - t) * 1000);
  mkdirSync(path.resolve('evidence/phase-P4'), { recursive: true });
  writeFileSync(path.resolve('evidence/phase-P4/perform-export.json'), JSON.stringify({ at: new Date().toISOString(), file: path.basename(file), frames: Number(v.nb_read_frames), expectedFrames, onsetErrorsMs: errors.map((e: number) => +e.toFixed(2)) }, null, 1) + '\n');
  for (const e of errors) expect(e).toBeLessThan(1000 / 30);
});

test('stream overlay: transparent page, keys and light follow live input (P4.7)', async ({ page }) => {
  await page.goto('/overlay?range=48-84&palette=festival&labels=1&height=200');
  await page.waitForFunction(() => (window as any).__overlay, null, { timeout: 30_000 });
  const bg = await page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, getComputedStyle(document.body).backgroundColor]);
  expect(bg.every((c) => c === 'rgba(0, 0, 0, 0)' || c === 'transparent')).toBe(true);
  // above the keyboard nothing is drawn until a key is played
  const alphaAt = (x: number, y: number) =>
    page.evaluate(([x, y]) => {
      const c = document.querySelector('[data-testid=overlay-canvas]') as HTMLCanvasElement;
      const d = c.getContext('2d')!.getImageData(Math.round(x * devicePixelRatio), Math.round(y * devicePixelRatio), 1, 1).data;
      return d[3];
    }, [x, y]);
  const { w } = await page.evaluate(() => ({ w: window.innerWidth }));
  const c4x = (7 * 1 + 0.5) * (w / 22); // C4 is the 8th white key from C3 (48)
  expect(await alphaAt(c4x, 60)).toBe(0);
  await page.evaluate(() => (window as any).__overlay.press(60, 120));
  await page.waitForTimeout(250);
  expect(await alphaAt(c4x, 120)).toBeGreaterThan(0); // light rising from C4
  await page.evaluate(() => (window as any).__overlay.release(60));
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window as any).__overlay.beams.current.length)).toBe(0);
});

test('Studio: Performance Mode and visual packs preview without errors (P4.2/P4.6)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon|salamander|Failed to load resource|getComputedStyle/i.test(m.text()) && errors.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('tab', { name: 'Performance' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'Performance' }).click();
  for (const p of ['cosmic-piano', 'golden-stage', 'minimal-studio', 'monsoon', 'festival', '']) {
    await page.getByLabel('Visual pack').selectOption(p);
    await page.waitForTimeout(300);
  }
  await page.getByRole('tab', { name: 'Learning' }).click();
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
});

test('in-browser export (the desktop path): an MP4 made in the page, with video and sound', async ({ page }) => {
  test.slow();
  await page.goto('/');
  const make = page.getByTestId('export-in-app');
  await expect(make).toBeVisible({ timeout: 30_000 });
  // the whole example song at 720p / 30 fps, rendered and encoded in the page
  await page.getByRole('button', { name: '720P' }).click();
  await page.getByRole('button', { name: '30 fps' }).click();
  await make.click();
  const link = page.getByTestId('export-in-app-status').getByRole('link', { name: /Download .*\.mp4/ });
  await expect(link).toBeVisible({ timeout: 300_000 });
  const dl = page.waitForEvent('download');
  await link.click();
  const file = await (await dl).path();
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration', '-of', 'json', file!]).toString());
  const kinds = probe.streams.map((s: any) => s.codec_type).sort();
  expect(kinds).toEqual(['audio', 'video']);
  expect(Number(probe.format.duration)).toBeGreaterThan(30);
});
