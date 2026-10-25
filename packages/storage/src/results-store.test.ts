import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IndexedDbResultsStore, MemoryResultsStore, type ResultsStore } from './results-store';
import { DocLibraryStore, DocResultsStore, MemoryDocBackend } from './doc-store';

const base = { songTitle: 'Jan Gan Man', tempo: 0.75, durationSec: 12, accuracy: 0.9 };

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbResultsStore(new IDBFactory())],
  ['memory', () => new MemoryResultsStore()],
  ['SQLite-style document store', () => new DocResultsStore(new MemoryDocBackend())],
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

it('results: listAll across songs, put keeps a synced row’s id (X4)', async () => {
  for (const s of [new MemoryResultsStore(), new IndexedDbResultsStore(new IDBFactory())]) {
    await s.add({ songId: 'a', songTitle: 'A', sectionIndex: 0, mode: 'learn', tempo: 1, at: 2, durationSec: 1 });
    await s.put({ id: 'r-remote', songId: 'b', songTitle: 'B', sectionIndex: 0, mode: 'test', tempo: 1, at: 1, durationSec: 1 });
    expect((await s.listAll()).map((r) => r.songId)).toEqual(['b', 'a']);
    expect((await s.list('b'))[0].id).toBe('r-remote');
  }
});
