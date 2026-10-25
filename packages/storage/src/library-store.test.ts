import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { IndexedDbLibraryStore, MemoryLibraryStore, contentHash, fnv1a64, type LibraryStore, type Position } from './library-store';
import { IndexedDbResultsStore } from './results-store';
import { DB_NAME } from './db';
import { DocLibraryStore, DocResultsStore, MemoryDocBackend } from './doc-store';

const song = (id: string, hash: string, addedAt: number) => ({
  id,
  title: `Song ${id}`,
  sourceName: `${id}.mid`,
  hash,
  size: 4,
  addedAt,
  timeline: { notes: [1, 2, 3] },
  bytes: new Uint8Array([77, 84, 104, 100]).buffer,
});
const pos = (songId: string, at: number): Position => ({ songId, songTitle: songId, plan: 'bracket', size: 'medium', sectionIndex: 0, stepIndex: 5, mode: 'test', tempo: 0.8, mastered: 2, total: 9, at });

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbLibraryStore(new IDBFactory())],
  ['memory', () => new MemoryLibraryStore()],
  ['SQLite-style document store', () => new DocLibraryStore(new MemoryDocBackend())],
] as [string, () => LibraryStore][]) {
  describe(`library store (${name})`, () => {
    it('saves songs with their original bytes, finds by hash, lists newest first', async () => {
      const s = make();
      await s.saveSong(song('upload:a', 'h1', 1));
      await s.saveSong(song('upload:b', 'h2', 2));
      expect((await s.listSongs()).map((x) => x.id)).toEqual(['upload:b', 'upload:a']);
      expect((await s.findByHash('h1'))?.id).toBe('upload:a');
      const got = await s.getSong<{ notes: number[] }>('upload:a');
      expect(got?.timeline.notes).toEqual([1, 2, 3]);
      expect(new Uint8Array(got!.bytes!)).toEqual(new Uint8Array([77, 84, 104, 100]));
    });

    it('positions and events; deleting a song removes all its rows', async () => {
      const s = make();
      await s.saveSong(song('upload:a', 'h1', 1));
      await s.setPosition(pos('upload:a', 5));
      await s.setPosition(pos('example:x', 9));
      await s.logEvent({ songId: 'upload:a', at: 1, kind: 'tempoSuggestion', accepted: true, detail: { from: 0.75, to: 0.8 } });
      expect((await s.listPositions()).map((p) => p.songId)).toEqual(['example:x', 'upload:a']);
      expect(await s.listEvents('upload:a')).toHaveLength(1);
      await s.deleteSong('upload:a');
      expect(await s.getSong('upload:a')).toBeUndefined();
      expect(await s.getPosition('upload:a')).toBeUndefined();
      expect(await s.listEvents('upload:a')).toEqual([]);
      expect(await s.getPosition('example:x')).toBeDefined();
    });

    it('section overrides per song and size; empty edits mean automatic again', async () => {
      const s = make();
      await s.setOverride('upload:a', 'medium', { add: [12], remove: [30] });
      expect(await s.getOverride('upload:a', 'medium')).toMatchObject({ add: [12], remove: [30] });
      expect(await s.getOverride('upload:a', 'small')).toBeUndefined();
      await s.setOverride('upload:a', 'medium', { add: [], remove: [] });
      expect(await s.getOverride('upload:a', 'medium')).toBeUndefined();
      await s.setOverride('upload:a', 'large', { add: [5], remove: [] });
      await s.deleteSong('upload:a');
      expect(await s.getOverride('upload:a', 'large')).toBeUndefined();
    });
  });
}

it('import → reload → identical project (IndexedDB reopened)', async () => {
  const factory = new IDBFactory();
  await new IndexedDbLibraryStore(factory).saveSong(song('upload:z', 'hz', 3));
  const again = await new IndexedDbLibraryStore(factory).getSong('upload:z');
  expect(again).toMatchObject({ id: 'upload:z', hash: 'hz', title: 'Song upload:z' });
});

it('migration: a v1 database with results keeps them after the v2 upgrade', async () => {
  const factory = new IDBFactory();
  // build a v1 database the way the previous release did
  await new Promise<void>((resolve, reject) => {
    const open = factory.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('results', { keyPath: 'id' }).createIndex('songId', 'songId');
    open.onsuccess = () => {
      const tx = open.result.transaction('results', 'readwrite');
      tx.objectStore('results').put({ id: 'r-old', songId: 's', sectionIndex: 0, mode: 'test', at: 1, tempo: 1, durationSec: 1, songTitle: 'S' });
      tx.oncomplete = () => {
        open.result.close();
        resolve();
      };
    };
    open.onerror = () => reject(open.error);
  });
  const results = await new IndexedDbResultsStore(factory).list('s');
  expect(results.map((r) => r.id)).toEqual(['r-old']);
  const lib = new IndexedDbLibraryStore(factory);
  await lib.setPosition(pos('s', 1));
  expect(await lib.getPosition('s')).toBeDefined();
});

it('content hash: SHA-256 hex, FNV fallback is stable', async () => {
  const buf = new TextEncoder().encode('abc').buffer;
  expect(await contentHash(buf)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(fnv1a64(new TextEncoder().encode('abc'))).toBe('e71fa2190541574b');
});

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbLibraryStore(new IDBFactory())],
  ['memory', () => new MemoryLibraryStore()],
  ['SQLite-style document store', () => new DocLibraryStore(new MemoryDocBackend())],
] as [string, () => LibraryStore][]) {
  it(`drop markers per song, sorted; empty = automatic (${name})`, async () => {
    const s = make();
    expect(await s.getDrops('example:x')).toEqual([]);
    await s.setDrops('example:x', [40.2, 26.4]);
    expect(await s.getDrops('example:x')).toEqual([26.4, 40.2]);
    expect(await s.getOverride('example:x', 'medium')).toBeUndefined(); // separate from section edits
    await s.setDrops('example:x', []);
    expect(await s.getDrops('example:x')).toEqual([]);
  });
}

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbLibraryStore(new IDBFactory())],
  ['memory', () => new MemoryLibraryStore()],
  ['SQLite-style document store', () => new DocLibraryStore(new MemoryDocBackend())],
] as [string, () => LibraryStore][]) {
  it(`analysis result and review are separate rows; re-analysis keeps the review (${name})`, async () => {
    const s = make();
    expect(await s.getAnalysis('upload:a')).toBeUndefined();
    await s.setAnalysis('upload:a', { version: 'analysis-1', key: 'Db major' });
    await s.setAnalysisReview('upload:a', { chords: { 3: { status: 'edited', value: 'Bbm' } } });
    await s.setAnalysis('upload:a', { version: 'analysis-2', key: 'Bb minor' }); // re-run
    expect(await s.getAnalysis('upload:a')).toEqual({ version: 'analysis-2', key: 'Bb minor' });
    expect(await s.getAnalysisReview('upload:a')).toEqual({ chords: { 3: { status: 'edited', value: 'Bbm' } } });
    await s.setAnalysisReview('upload:a', undefined); // revert all
    expect(await s.getAnalysisReview('upload:a')).toBeUndefined();
    await s.setAnalysisReview('upload:a', { x: 1 });
    await s.saveSong(song('upload:a', 'h1', 1));
    await s.deleteSong('upload:a');
    expect(await s.getAnalysis('upload:a')).toBeUndefined();
    expect(await s.getAnalysisReview('upload:a')).toBeUndefined();
  });
}

it('a v3 database upgrades to v4 and keeps its overrides', async () => {
  const idb = new IDBFactory();
  await new Promise<void>((resolve, reject) => {
    const open = idb.open(DB_NAME, 3);
    open.onupgradeneeded = () => {
      const db = open.result;
      for (const st of ['results', 'songs', 'positions', 'events']) db.createObjectStore(st, { keyPath: st === 'positions' ? 'songId' : 'id' });
      db.createObjectStore('overrides', { keyPath: 'key' }).createIndex('songId', 'songId');
    };
    open.onsuccess = () => {
      const tx = open.result.transaction('overrides', 'readwrite');
      tx.objectStore('overrides').put({ key: 'upload:a|medium', songId: 'upload:a', size: 'medium', add: [4], remove: [], updatedAt: 1 });
      tx.oncomplete = () => (open.result.close(), resolve());
    };
    open.onerror = () => reject(open.error);
  });
  const s = new IndexedDbLibraryStore(idb);
  expect(await s.getOverride('upload:a', 'medium')).toMatchObject({ add: [4] });
  await s.setAnalysis('upload:a', { v: 1 });
  expect(await s.getAnalysis('upload:a')).toEqual({ v: 1 });
});

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbLibraryStore(new IDBFactory())],
  ['memory', () => new MemoryLibraryStore()],
  ['SQLite-style document store', () => new DocLibraryStore(new MemoryDocBackend())],
] as [string, () => LibraryStore][]) {
  it(`lessons are kept on the device, newest first, and can be removed (${name})`, async () => {
    const s = make();
    await s.saveLesson({ id: 'a', title: 'A', updatedAt: 1 });
    await s.saveLesson({ id: 'b', title: 'B', updatedAt: 2 });
    await s.saveLesson({ id: 'a', title: 'A v2', updatedAt: 3 });
    expect((await s.listLessons<{ id: string; title: string }>()).map((l) => l.title)).toEqual(['A v2', 'B']);
    expect(await s.getLesson<{ title: string }>('b')).toMatchObject({ title: 'B' });
    await s.deleteLesson('b');
    expect(await s.getLesson('b')).toBeUndefined();
  });
}

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbLibraryStore(new IDBFactory())],
  ['memory', () => new MemoryLibraryStore()],
  ['SQLite-style document store', () => new DocLibraryStore(new MemoryDocBackend())],
] as [string, () => LibraryStore][]) {
  it(`lyrics per song, separate from analysis and reviews, removed with the song (${name})`, async () => {
    const s = make();
    await s.setAnalysisReview('upload:a', { r: 1 });
    await s.setLyrics('upload:a', { version: 1, lines: [{ id: 'l1', tick: 0, text: 'Jana' }] });
    expect(await s.getLyrics('upload:a')).toMatchObject({ lines: [{ text: 'Jana' }] });
    expect(await s.getAnalysisReview('upload:a')).toEqual({ r: 1 });
    await s.setLyrics('upload:a', undefined);
    expect(await s.getLyrics('upload:a')).toBeUndefined();
    await s.setLyrics('upload:a', { version: 1, lines: [] });
    await s.saveSong(song('upload:a', 'h1', 1));
    await s.deleteSong('upload:a');
    expect(await s.getLyrics('upload:a')).toBeUndefined();
  });
}

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbLibraryStore(new IDBFactory())],
  ['memory', () => new MemoryLibraryStore()],
  ['SQLite-style document store', () => new DocLibraryStore(new MemoryDocBackend())],
] as [string, () => LibraryStore][]) {
  it(`media: metadata and bytes kept apart; edits (segments, grid, alignment) persist; delete removes both (${name})`, async () => {
    const s = make();
    const meta = { id: 'm1', name: 'take.mp3', type: 'audio/mpeg', kind: 'audio' as const, size: 4, addedAt: 1, updatedAt: 1, duration: 3, peaks: [[-0.5, 0.5]] as [number, number][], segments: [] };
    await s.saveMedia(meta, new Uint8Array([1, 2, 3, 4]).buffer);
    await s.saveMedia({ ...meta, segments: [{ start: 1.5, label: 'A' }], grid: { bpm: 120, firstDownbeat: 0.5, meter: [4, 4] }, alignment: { songId: 'example:x', offset: 0.2, rate: 1 }, updatedAt: 2 });
    expect(await s.getMedia('m1')).toMatchObject({ segments: [{ start: 1.5 }], grid: { bpm: 120 }, alignment: { offset: 0.2 } });
    expect(new Uint8Array((await s.getMediaBytes('m1'))!)).toEqual(new Uint8Array([1, 2, 3, 4])); // bytes kept
    expect((await s.listMedia()).map((m) => m.id)).toEqual(['m1']);
    await s.deleteMedia('m1');
    expect(await s.getMedia('m1')).toBeUndefined();
    expect(await s.getMediaBytes('m1')).toBeUndefined();
  });
}

for (const [name, make] of [
  ['IndexedDB', () => new IndexedDbLibraryStore(new IDBFactory())],
  ['memory', () => new MemoryLibraryStore()],
  ['SQLite-style document store', () => new DocLibraryStore(new MemoryDocBackend())],
] as [string, () => LibraryStore][]) {
  it(`sync helpers: list overrides and analysis rows, a small key-value store (${name})`, async () => {
    const s = make();
    await s.setOverride('upload:a', 'medium', { add: [3], remove: [] });
    await s.setDrops('upload:a', [12.5]);
    expect((await s.listOverrides()).map((o) => o.key).sort()).toEqual(['upload:a|drops', 'upload:a|medium']);
    await s.setLyrics('upload:a', { lines: [] });
    await s.setAnalysisReview('upload:b', { r: 1 });
    expect(await s.listAnalysisRows('lyrics')).toEqual([{ songId: 'upload:a', data: { lines: [] } }]);
    expect(await s.listAnalysisRows('review')).toEqual([{ songId: 'upload:b', data: { r: 1 } }]);
    await s.setKv('sync', { cursor: 4 });
    expect(await s.getKv('sync')).toEqual({ cursor: 4 });
    await s.setKv('sync', undefined);
    expect(await s.getKv('sync')).toBeUndefined();
  });
}

describe('moving to the desktop SQLite store', () => {
  it('copies songs, positions, events, overrides, analysis, lyrics, metrics, recordings, lessons and results once', async () => {
    const { copyLibrary, DocLibraryStore: Doc, DocResultsStore: DocR, MemoryDocBackend: Mem } = await import('./doc-store');
    const { MemoryResultsStore } = await import('./results-store');
    const from = new MemoryLibraryStore();
    const fromR = new MemoryResultsStore();
    await from.saveSong(song('upload:a', 'h1', 1));
    await from.setPosition(pos('upload:a', 5));
    await from.logEvent({ songId: 'upload:a', at: 1, kind: 'coach', accepted: false, detail: { rule: 'x' } });
    await from.setOverride('upload:a', 'medium', { add: [3], remove: [] });
    await from.setAnalysis('upload:a', { key: 'Db major' });
    await from.setAnalysisReview('upload:a', { songId: 'upload:a' });
    await from.setLyrics('upload:a', { version: 1, lines: [] });
    await from.addMetric({ id: 'm1', at: 1, type: 'x' });
    await from.saveMedia({ id: 'media-1', name: 'a.wav', type: 'audio/wav', kind: 'audio', size: 3, addedAt: 1, updatedAt: 1, duration: 1, peaks: [], segments: [] }, new Uint8Array([1, 2, 3]).buffer);
    await from.saveLesson({ id: 'lesson-1', updatedAt: 1 });
    await fromR.add({ songId: 'upload:a', songTitle: 'A', sectionIndex: 0, mode: 'test', tempo: 1, at: 1, durationSec: 3 });
    const db = new Mem();
    const to = new Doc(db);
    const toR = new DocR(db);
    expect(await copyLibrary(from, to, fromR, toR)).toEqual({ songs: 1, results: 1 });
    expect(new Uint8Array((await to.getSong('upload:a'))!.bytes!)).toEqual(new Uint8Array([77, 84, 104, 100]));
    expect((await to.getPosition('upload:a'))?.stepIndex).toBe(5);
    expect(await to.listEvents('upload:a')).toHaveLength(1);
    expect((await to.getOverride('upload:a', 'medium'))?.add).toEqual([3]);
    expect(await to.getAnalysis('upload:a')).toEqual({ key: 'Db major' });
    expect(await to.getAnalysisReview('upload:a')).toEqual({ songId: 'upload:a' });
    expect(await to.getLyrics('upload:a')).toEqual({ version: 1, lines: [] });
    expect(await to.listMetrics()).toHaveLength(1);
    expect(new Uint8Array((await to.getMediaBytes('media-1'))!)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await to.listLessons()).toHaveLength(1);
    expect(await toR.list('upload:a')).toHaveLength(1);
  });
});
