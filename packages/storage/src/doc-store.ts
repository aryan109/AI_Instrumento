/**
 * The library and results stores on a plain document store (plan X1: SQLite on the desktop). A
 * backend keeps rows of (table, key, optional index value, JSON); the desktop app's backend is a
 * SQLite file in the app's data folder (Rust, apps/desktop), the tests use an in-memory one that
 * round-trips through JSON exactly like the real one. Same contract tests as IndexedDB and memory.
 * File bytes (songs, recordings) travel as base64 inside the JSON.
 */
import type { LearnerEvent, LibraryStore, Position, SavedMedia, SavedSong, SectionOverride } from './library-store';
import type { LearnResult, ResultsStore } from './results-store';

export interface DocBackend {
  get(table: string, key: string): Promise<string | null>;
  put(table: string, key: string, json: string, index?: string | null): Promise<void>;
  delete(table: string, key: string): Promise<void>;
  /** all rows of a table, or only those whose index equals `index` */
  list(table: string, index?: string | null): Promise<string[]>;
  deleteWhere(table: string, index: string): Promise<void>;
  clear(table: string): Promise<void>;
}

/** in memory, through JSON (what the SQLite backend stores) — for tests and as a fallback */
export class MemoryDocBackend implements DocBackend {
  private rows = new Map<string, Map<string, { json: string; index: string | null }>>();
  private t(table: string) {
    if (!this.rows.has(table)) this.rows.set(table, new Map());
    return this.rows.get(table)!;
  }
  async get(table: string, key: string) {
    return this.t(table).get(key)?.json ?? null;
  }
  async put(table: string, key: string, json: string, index: string | null = null) {
    this.t(table).set(key, { json, index });
  }
  async delete(table: string, key: string) {
    this.t(table).delete(key);
  }
  async list(table: string, index: string | null = null) {
    return [...this.t(table).values()].filter((r) => index === null || index === undefined || r.index === index).map((r) => r.json);
  }
  async deleteWhere(table: string, index: string) {
    for (const [k, r] of this.t(table)) if (r.index === index) this.t(table).delete(k);
  }
  async clear(table: string) {
    this.t(table).clear();
  }
}

// ArrayBuffers survive JSON as {"__b64": "..."}
const toB64 = (buf: ArrayBuffer) => {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
};
export const encode = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof ArrayBuffer ? { __b64: toB64(x) } : ArrayBuffer.isView(x) ? { __b64: toB64(x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength) as ArrayBuffer) } : x));
export const decode = <T>(s: string): T => JSON.parse(s, (_k, x) => (x && typeof x === 'object' && typeof x.__b64 === 'string' && Object.keys(x).length === 1 ? fromB64(x.__b64) : x)) as T;

const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const analysisKey = (songId: string, kind: string) => `${songId}|${kind}`;
const overrideKey = (songId: string, size: string) => `${songId}|${size}`;
const DROPS = 'drops';

export class DocLibraryStore implements LibraryStore {
  constructor(private db: DocBackend) {}
  private async getRow<T>(table: string, key: string): Promise<T | undefined> {
    const s = await this.db.get(table, key);
    return s === null ? undefined : decode<T>(s);
  }
  private async all<T>(table: string, index?: string): Promise<T[]> {
    return (await this.db.list(table, index ?? null)).map((s) => decode<T>(s));
  }

  async saveSong<T>(song: SavedSong<T>) {
    await this.db.put('songs', song.id, encode(song), song.hash);
    return song;
  }
  async getSong<T>(id: string) {
    return this.getRow<SavedSong<T>>('songs', id);
  }
  async findByHash<T>(hash: string) {
    return (await this.all<SavedSong<T>>('songs', hash))[0];
  }
  async listSongs<T>() {
    return (await this.all<SavedSong<T>>('songs')).sort((a, b) => b.addedAt - a.addedAt);
  }
  async deleteSong(id: string) {
    await this.db.delete('songs', id);
    await this.db.delete('positions', id);
    await this.db.deleteWhere('events', id);
    await this.db.deleteWhere('overrides', id);
    await this.db.deleteWhere('analysis', id);
  }
  async setPosition(p: Position) {
    await this.db.put('positions', p.songId, encode(p));
  }
  async getPosition(songId: string) {
    return this.getRow<Position>('positions', songId);
  }
  async listPositions() {
    return (await this.all<Position>('positions')).sort((a, b) => b.at - a.at);
  }
  async logEvent(e: Omit<LearnerEvent, 'id'>) {
    const row = { ...e, id: newId('e') };
    await this.db.put('events', row.id, encode(row), row.songId);
    return row;
  }
  async listEvents(songId: string) {
    return (await this.all<LearnerEvent>('events', songId)).sort((a, b) => a.at - b.at);
  }
  async getOverride(songId: string, size: string) {
    return this.getRow<SectionOverride>('overrides', overrideKey(songId, size));
  }
  async setOverride(songId: string, size: string, edits: { add: number[]; remove: number[] }) {
    const key = overrideKey(songId, size);
    if (!edits.add.length && !edits.remove.length) return this.db.delete('overrides', key);
    const row: SectionOverride = { key, songId, size, add: [...edits.add], remove: [...edits.remove], updatedAt: Date.now() };
    await this.db.put('overrides', key, encode(row), songId);
  }
  async getDrops(songId: string) {
    return (await this.getOverride(songId, DROPS))?.add ?? [];
  }
  async setDrops(songId: string, drops: number[]) {
    await this.setOverride(songId, DROPS, { add: [...drops].sort((a, b) => a - b), remove: [] });
  }
  private async putAnalysis(songId: string, kind: 'result' | 'review' | 'lyrics', data: unknown) {
    const key = analysisKey(songId, kind);
    if (data === undefined) return this.db.delete('analysis', key);
    await this.db.put('analysis', key, encode({ key, songId, kind, data, updatedAt: Date.now() }), songId);
  }
  private async analysis<T>(songId: string, kind: string) {
    return (await this.getRow<{ data: T }>('analysis', analysisKey(songId, kind)))?.data;
  }
  async getAnalysis<T>(songId: string) {
    return this.analysis<T>(songId, 'result');
  }
  async setAnalysis<T>(songId: string, result: T) {
    await this.putAnalysis(songId, 'result', result);
  }
  async getAnalysisReview<T>(songId: string) {
    return this.analysis<T>(songId, 'review');
  }
  async setAnalysisReview<T>(songId: string, review: T | undefined) {
    await this.putAnalysis(songId, 'review', review);
  }
  async getLyrics<T>(songId: string) {
    return this.analysis<T>(songId, 'lyrics');
  }
  async setLyrics<T>(songId: string, lyrics: T | undefined) {
    await this.putAnalysis(songId, 'lyrics', lyrics);
  }
  async listOverrides() {
    return this.all<SectionOverride>('overrides');
  }
  async listAnalysisRows<T>(kind: 'lyrics' | 'review') {
    return (await this.all<{ songId: string; kind: string; data: T }>('analysis')).filter((r) => r.kind === kind).map((r) => ({ songId: r.songId, data: r.data }));
  }
  async addMetric<T extends { id: string }>(event: T) {
    await this.db.put('metrics', event.id, encode(event));
  }
  async listMetrics<T>() {
    return (await this.all<T>('metrics')).sort((a, b) => ((a as { at?: number }).at ?? 0) - ((b as { at?: number }).at ?? 0));
  }
  async clearMetrics() {
    await this.db.clear('metrics');
  }
  async getKv<T>(key: string) {
    return this.getRow<{ value: T }>('kv', key).then((r) => r?.value);
  }
  async setKv<T>(key: string, value: T | undefined) {
    if (value === undefined) return this.db.delete('kv', key);
    await this.db.put('kv', key, encode({ value }));
  }
  async saveMedia(meta: SavedMedia, bytes?: ArrayBuffer) {
    await this.db.put('media', meta.id, encode(meta));
    if (bytes) await this.db.put('mediaBytes', meta.id, encode({ bytes }));
  }
  async getMedia(id: string) {
    return this.getRow<SavedMedia>('media', id);
  }
  async getMediaBytes(id: string) {
    return (await this.getRow<{ bytes: ArrayBuffer }>('mediaBytes', id))?.bytes;
  }
  async listMedia() {
    return (await this.all<SavedMedia>('media')).sort((a, b) => b.addedAt - a.addedAt);
  }
  async deleteMedia(id: string) {
    await this.db.delete('media', id);
    await this.db.delete('mediaBytes', id);
  }
  async saveLesson<T extends { id: string }>(lesson: T) {
    await this.db.put('lessons', lesson.id, encode(lesson));
  }
  async getLesson<T>(id: string) {
    return this.getRow<T>('lessons', id);
  }
  async listLessons<T>() {
    return (await this.all<T>('lessons')).sort((a, b) => ((b as { updatedAt?: number }).updatedAt ?? 0) - ((a as { updatedAt?: number }).updatedAt ?? 0));
  }
  async deleteLesson(id: string) {
    await this.db.delete('lessons', id);
  }
}

export class DocResultsStore implements ResultsStore {
  constructor(private db: DocBackend) {}
  async add(result: Omit<LearnResult, 'id'>) {
    const row = { ...result, id: newId('r') } as LearnResult;
    await this.put(row);
    return row;
  }
  async put(result: LearnResult) {
    await this.db.put('results', result.id, encode(result), result.songId);
  }
  async list(songId: string) {
    return (await this.db.list('results', songId)).map((s) => decode<LearnResult>(s)).sort((a, b) => a.at - b.at);
  }
  async clear(songId: string) {
    await this.db.deleteWhere('results', songId);
  }
  async listAll() {
    return (await this.db.list('results', null)).map((s) => decode<LearnResult>(s)).sort((a, b) => a.at - b.at);
  }
}

/** every table a DocBackend holds (for "delete everything on this device") */
export const DOC_TABLES = ['songs', 'positions', 'events', 'overrides', 'analysis', 'metrics', 'kv', 'media', 'mediaBytes', 'lessons', 'results'];

// ------------------------------------------------------------------ which store the app uses

let backend: DocBackend | null = null;
/** the desktop app installs its SQLite backend before any page code runs */
export function setDocBackend(b: DocBackend | null) {
  backend = b;
}
export const docBackend = () => backend;

/**
 * Copy everything from another store (the IndexedDB one an earlier app version used) into this
 * one, once: songs, positions, events, overrides, analysis rows, lyrics, metrics, recordings,
 * lessons and results. Small device values (the sync engine's state) start fresh.
 */
export async function copyLibrary(from: LibraryStore, to: LibraryStore, fromResults: ResultsStore, toResults: ResultsStore): Promise<{ songs: number; results: number }> {
  const songs = await from.listSongs();
  for (const s of songs) {
    await to.saveSong(s);
    const p = await from.getPosition(s.id);
    if (p) await to.setPosition(p);
    const a = await from.getAnalysis(s.id);
    if (a !== undefined) await to.setAnalysis(s.id, a);
  }
  for (const p of await from.listPositions()) await to.setPosition(p);
  const ids = new Set([...songs.map((s) => s.id), ...(await from.listPositions()).map((p) => p.songId)]);
  for (const id of ids) {
    for (const e of await from.listEvents(id)) await to.logEvent({ songId: e.songId, at: e.at, kind: e.kind, accepted: e.accepted, detail: e.detail });
    const a = await from.getAnalysis(id);
    if (a !== undefined) await to.setAnalysis(id, a);
  }
  for (const o of await from.listOverrides()) await to.setOverride(o.songId, o.size, { add: o.add, remove: o.remove });
  for (const r of await from.listAnalysisRows('review')) await to.setAnalysisReview(r.songId, r.data);
  for (const r of await from.listAnalysisRows('lyrics')) await to.setLyrics(r.songId, r.data);
  for (const m of await from.listMetrics<{ id: string }>()) await to.addMetric(m);
  for (const m of await from.listMedia()) await to.saveMedia(m, await from.getMediaBytes(m.id));
  for (const l of await from.listLessons<{ id: string }>()) await to.saveLesson(l);
  const results = await fromResults.listAll();
  for (const r of results) await toResults.put(r);
  return { songs: songs.length, results: results.length };
}
