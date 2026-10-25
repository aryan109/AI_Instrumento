import { describe, it, expect, vi, afterEach } from 'vitest';
import { MemoryLibraryStore } from '@keysutra/storage';
import { createTracker } from './track';

afterEach(() => vi.restoreAllMocks());

describe('metrics recording (§14)', () => {
  it('opted out: nothing is recorded and nothing touches the network', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'));
    const store = new MemoryLibraryStore();
    const t = createTracker(store, () => false);
    expect(await t.track({ type: 'tempo_changed', from: 0.6, to: 0.7 })).toBe(false);
    expect(await store.listMetrics()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('on (the default): events are stored on this device only — still no network', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}'));
    const store = new MemoryLibraryStore();
    const t = createTracker(store, () => true, () => 1000);
    expect(await t.track({ type: 'song_completed', songId: 's1' })).toBe(true);
    expect(await t.track({ type: 'tempo_changed', from: 0.6, to: 0.7 })).toBe(true);
    expect((await store.listMetrics<{ type: string }>()).map((e) => e.type)).toEqual(['song_completed', 'tempo_changed']);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('anything outside the event schema is refused', async () => {
    const store = new MemoryLibraryStore();
    const t = createTracker(store, () => true);
    expect(await t.track({ type: 'tempo_changed', from: 'slow' } as never)).toBe(false);
    expect(await store.listMetrics()).toEqual([]);
  });
});
