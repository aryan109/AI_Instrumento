import { describe, it, expect, afterEach, vi } from 'vitest';
import { loadBundle, openBundled } from '../apps/web/src/components/play/bundled';

const bundle = { version: '1.0.0', builtAt: '2026-11-01T00:00:00Z', preset: '1080p-30-16:9-classic-aurora', songs: [{ id: 'a', title: 'A', duration: 72, bytes: 3 }] };
const answer = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => body, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });

describe('songs built into the Android app', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the built-in list, or null when this build has none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(bundle)));
    expect((await loadBundle())?.songs.map((s) => s.id)).toEqual(['a']);
    vi.stubGlobal('fetch', vi.fn(async () => answer(null, false)));
    expect(await loadBundle()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => answer({ ...bundle, songs: [] })));
    expect(await loadBundle()).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await loadBundle()).toBeNull();
  });

  it('opens a song from inside the app once, and keeps the last one in memory', async () => {
    const fetch = vi.fn(async (u: string) => answer(u.endsWith('.json') ? { notes: [] } : null));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:a', revokeObjectURL: vi.fn() });
    const first = await openBundled('a');
    expect(first.url).toBe('blob:a');
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(['/songs/a/timeline.json', '/songs/a/video.mp4']);
    await openBundled('a');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('says so when a song is missing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(null, false)));
    await expect(openBundled('gone')).rejects.toThrow(/missing from the app/);
  });
});
