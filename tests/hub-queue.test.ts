import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error plain ESM script without types
import { RenderQueue, DEFAULT_PRESET, songId } from '../scripts/hub/queue.mjs';
import { parseRange, songFileName } from '../apps/web/src/app/api/hub/hub';

const EXAMPLE = path.resolve(__dirname, '..', 'examples', 'laxmi mata aarti.mid');

describe('hub render queue', () => {
  let dir: string;
  let songs: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'hub-'));
    songs = path.join(dir, 'songs');
    mkdirSync(songs);
    copyFileSync(EXAMPLE, path.join(songs, 'laxmi mata aarti.mid'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const fake = (calls: string[], fail = false) => async (song: { name: string }, out: string, onProgress: (s: string, f: number) => void) => {
    calls.push(song.name);
    onProgress('video', 0.5);
    if (fail) throw new Error('no GPU');
    writeFileSync(path.join(out, 'timeline.json'), '{}');
    writeFileSync(path.join(out, 'video.mp4'), 'mp4');
    return { duration: 66.5 };
  };
  const index = () => JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8'));

  it('renders a new song once, stores it under its content hash, and lists it as ready', async () => {
    const calls: string[] = [];
    const q = new RenderQueue({ hubDir: dir, songDirs: [songs], render: fake(calls) });
    const id = songId(readFileSync(EXAMPLE));
    expect(await q.tick()).toBe(id);
    expect(await q.tick()).toBeNull();
    expect(calls).toEqual(['laxmi mata aarti.mid']);
    for (const f of ['song.mid', 'timeline.json', 'video.mp4', 'manifest.json']) expect(existsSync(path.join(dir, 'renders', id, f))).toBe(true);
    expect(index().songs).toEqual([expect.objectContaining({ id, title: 'laxmi mata aarti', state: 'ready', duration: 66.5 })]);
  });

  it('a changed file or a new look renders again', async () => {
    const calls: string[] = [];
    await new RenderQueue({ hubDir: dir, songDirs: [songs], render: fake(calls) }).tick();
    await new RenderQueue({ hubDir: dir, songDirs: [songs], render: fake(calls), preset: { ...DEFAULT_PRESET, res: '1080p' } }).tick();
    expect(calls).toHaveLength(2);
  });

  it('a failed render is reported and not retried until the file changes', async () => {
    const calls: string[] = [];
    const q = new RenderQueue({ hubDir: dir, songDirs: [songs], render: fake(calls, true) });
    await q.tick();
    expect(await q.tick()).toBeNull();
    expect(calls).toHaveLength(1);
    expect(index().songs[0]).toMatchObject({ state: 'failed', error: 'no GPU' });
    expect(existsSync(path.join(dir, 'renders', songId(readFileSync(EXAMPLE)), 'manifest.json'))).toBe(false);
  });
});

describe('hub web helpers', () => {
  it('byte ranges for video seeking', () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(parseRange('bytes=-30', 100)).toEqual({ start: 70, end: 99 });
    expect(parseRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange('bytes=100-', 100)).toBe('invalid');
    expect(parseRange('items=0-1', 100)).toBe('invalid');
  });

  it('uploaded file names stay inside the songs folder', () => {
    expect(songFileName('Laxmi Mata Aarti.mid')).toBe('Laxmi Mata Aarti.mid');
    expect(songFileName('../../etc/passwd')).toBe('passwd.mid');
    expect(songFileName('a<b>.midi')).toBe('a_b_.midi');
    expect(songFileName('...')).toBeNull();
  });
});
