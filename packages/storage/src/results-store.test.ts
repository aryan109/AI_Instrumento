import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IndexedDbResultsStore, MemoryResultsStore, type ResultsStore } from './results-store';

const base = { songTitle: 'Jan Gan Man', tempo: 0.75, durationSec: 12, accuracy: 0.9 };

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbResultsStore(new IDBFactory())],
  ['memory', () => new MemoryResultsStore()],
] as [string, () => ResultsStore][]) {
  describe(`results store (${name})`, () => {
    it('adds, lists per song in time order, and clears', async () => {
      const s = make();
      await s.add({ ...base, songId: 'a', sectionIndex: 1, mode: 'test', at: 2000 });
      await s.add({ ...base, songId: 'a', sectionIndex: 0, mode: 'practise', at: 1000 });
      await s.add({ ...base, songId: 'b', sectionIndex: 0, mode: 'learn', at: 1500 });
      const a = await s.list('a');
      expect(a.map((r) => r.at)).toEqual([1000, 2000]);
      expect(a.every((r) => r.id.startsWith('r-'))).toBe(true);
      await s.clear('a');
      expect(await s.list('a')).toEqual([]);
      expect((await s.list('b')).length).toBe(1);
    });
  });
}

it('IndexedDB results survive reopening the database (reload)', async () => {
  const factory = new IDBFactory();
  await new IndexedDbResultsStore(factory).add({ ...base, songId: 's', sectionIndex: 2, mode: 'test', at: 1 });
  const reopened = new IndexedDbResultsStore(factory);
  const rows = await reopened.list('s');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ sectionIndex: 2, mode: 'test', accuracy: 0.9 });
});
