/**
 * Imported songs, "continue where you left off" and learner choices, on this device (plan L1.6,
 * L3.5, L3.8). Imports keep the original file bytes untouched and are deduplicated by content hash.
 */
import { openDb, req, hasIndexedDb } from './db';
import { DocLibraryStore, docBackend } from './doc-store';

export interface SavedSong<T = unknown> {
  /** "upload:<hash>" */
  id: string;
  title: string;
  sourceName: string;
  /** content hash of the original file (SHA-256 hex when available, else FNV-1a) */
  hash: string;
  size: number;
  addedAt: number;
  /** the analysed performance timeline (melody / lead part) */
  timeline: T;
  /** every non-drum part (for hand selection); rebuilt from `bytes` when missing */
  timelineAll?: T;
  /** the original file, untouched */
  bytes?: ArrayBuffer;
  /** imported file, or a performance recorded on this device (P4.5) */
  provenance?: 'import' | 'userPerformance';
  /** who built the timeline: the on-device builder, or the analyzer service (fallback) */
  builder?: 'device' | 'analyzer';
}

/** an imported recording (C6.4); the file's bytes are stored apart so listing stays light */
export interface SavedMedia {
  id: string;
  name: string;
  /** MIME type, e.g. audio/mpeg, video/mp4 */
  type: string;
  kind: 'audio' | 'video';
  size: number;
  addedAt: number;
  updatedAt: number;
  /** seconds, from decoding */
  duration: number;
  /** waveform for display: [min, max] per bucket */
  peaks: [number, number][];
  segments: { start: number; label: string }[];
  grid?: { bpm: number; firstDownbeat: number; meter: [number, number] };
  alignment?: { songId: string; offset: number; rate: number };
}

export interface Position {
  songId: string;
  songTitle: string;
  plan: 'single' | 'bracket';
  size: string;
  sectionIndex: number;
  stepIndex: number;
  mode: string;
  tempo: number;
  /** summary for the library: units mastered / total in the saved plan */
  mastered: number;
  total: number;
  at: number;
}

export interface LearnerEvent {
  id: string;
  songId: string;
  at: number;
  /** 'coach': a Sutra coach suggestion (P5.4), with its rule, confidence and evidence in `detail` */
  kind: 'tempoSuggestion' | 'recommendation' | 'coach';
  accepted: boolean;
  detail: Record<string, unknown>;
}

/** manual section boundaries (note ids that start a section), on top of the automatic ones */
export interface SectionOverride {
  key: string;
  songId: string;
  size: string;
  add: number[];
  remove: number[];
  updatedAt: number;
}

/**
 * Song analysis on this device (P5.3): the analyzer's result is cached as-is ("result"), and the
 * learner's accept/edit/reject decisions are a separate row ("review"); the lyric track (C6.2) is a
 * third row ("lyrics"), separate from the notes, so a re-analysis replaces
 * the result and never the review. Rows are opaque here; music-core defines their shape.
 */
interface AnalysisRow {
  key: string;
  songId: string;
  kind: 'result' | 'review' | 'lyrics';
  data: unknown;
  updatedAt: number;
}
const analysisKey = (songId: string, kind: AnalysisRow['kind']) => `${songId}|${kind}`;

const overrideKey = (songId: string, size: string) => `${songId}|${size}`;
/** drop markers share the overrides store under this pseudo section size */
const DROPS = 'drops';

export interface LibraryStore {
  saveSong<T>(song: SavedSong<T>): Promise<SavedSong<T>>;
  getSong<T>(id: string): Promise<SavedSong<T> | undefined>;
  findByHash<T>(hash: string): Promise<SavedSong<T> | undefined>;
  listSongs<T>(): Promise<SavedSong<T>[]>;
  /** removes the song, its position, its events and (via the results store) nothing else */
  deleteSong(id: string): Promise<void>;
  setPosition(p: Position): Promise<void>;
  getPosition(songId: string): Promise<Position | undefined>;
  listPositions(): Promise<Position[]>;
  logEvent(e: Omit<LearnerEvent, 'id'>): Promise<LearnerEvent>;
  listEvents(songId: string): Promise<LearnerEvent[]>;
  getOverride(songId: string, size: string): Promise<SectionOverride | undefined>;
  /** empty add/remove deletes the override (back to automatic) */
  setOverride(songId: string, size: string, edits: { add: number[]; remove: number[] }): Promise<void>;
  /** manual Performance Mode drop markers (song seconds); empty = automatic (P4.3) */
  getDrops(songId: string): Promise<number[]>;
  setDrops(songId: string, drops: number[]): Promise<void>;
  /** the analyzer's latest result for this song (cached so review works offline) */
  getAnalysis<T>(songId: string): Promise<T | undefined>;
  setAnalysis<T>(songId: string, result: T): Promise<void>;
  /** the learner's decisions on top of the analysis; undefined clears them */
  getAnalysisReview<T>(songId: string): Promise<T | undefined>;
  setAnalysisReview<T>(songId: string, review: T | undefined): Promise<void>;
  /** the song's lyric track (C6.2, music-core `LyricTrack`); undefined removes it */
  getLyrics<T>(songId: string): Promise<T | undefined>;
  setLyrics<T>(songId: string, lyrics: T | undefined): Promise<void>;
  /** every section-edit / drop-marker override (sync, X4) */
  listOverrides(): Promise<SectionOverride[]>;
  /** every lyric track / analysis review, with its song (sync, X4) */
  listAnalysisRows<T>(kind: 'lyrics' | 'review'): Promise<{ songId: string; data: T }[]>;
  /** usage events (§14), stored on this device; rows are learning-engine MetricEvents */
  addMetric<T extends { id: string }>(event: T): Promise<void>;
  listMetrics<T>(): Promise<T[]>;
  clearMetrics(): Promise<void>;
  /** small device-local values (the sync engine's state) */
  getKv<T>(key: string): Promise<T | undefined>;
  setKv<T>(key: string, value: T | undefined): Promise<void>;
  /** imported audio / video (C6.4) */
  saveMedia(meta: SavedMedia, bytes?: ArrayBuffer): Promise<void>;
  getMedia(id: string): Promise<SavedMedia | undefined>;
  getMediaBytes(id: string): Promise<ArrayBuffer | undefined>;
  listMedia(): Promise<SavedMedia[]>;
  deleteMedia(id: string): Promise<void>;
  /** teacher-made lessons (C6.1); rows are lesson packages (`timeline-schema` LessonSchema) */
  saveLesson<T extends { id: string }>(lesson: T): Promise<void>;
  getLesson<T>(id: string): Promise<T | undefined>;
  listLessons<T>(): Promise<T[]>;
  deleteLesson(id: string): Promise<void>;
}

const newId = () => `e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class MemoryLibraryStore implements LibraryStore {
  private songs = new Map<string, SavedSong>();
  private positions = new Map<string, Position>();
  private events: LearnerEvent[] = [];
  private overrides = new Map<string, SectionOverride>();
  private analysis = new Map<string, AnalysisRow>();
  private lessons = new Map<string, unknown>();
  private media = new Map<string, SavedMedia>();
  private kv = new Map<string, unknown>();
  private metrics = new Map<string, unknown>();
  async addMetric<T extends { id: string }>(event: T) {
    this.metrics.set(event.id, structuredClone(event));
  }
  async listMetrics<T>() {
    return [...this.metrics.values()].sort((a, b) => ((a as { at: number }).at ?? 0) - ((b as { at: number }).at ?? 0)) as T[];
  }
  async clearMetrics() {
    this.metrics.clear();
  }
  async listOverrides() {
    return [...this.overrides.values()];
  }
  async listAnalysisRows<T>(kind: 'lyrics' | 'review') {
    return [...this.analysis.values()].filter((r) => r.kind === kind).map((r) => ({ songId: r.songId, data: r.data as T }));
  }
  async getKv<T>(key: string) {
    return this.kv.get(key) as T | undefined;
  }
  async setKv<T>(key: string, value: T | undefined) {
    if (value === undefined) this.kv.delete(key);
    else this.kv.set(key, structuredClone(value));
  }
  private mediaBytes = new Map<string, ArrayBuffer>();
  async saveMedia(meta: SavedMedia, bytes?: ArrayBuffer) {
    this.media.set(meta.id, structuredClone(meta));
    if (bytes) this.mediaBytes.set(meta.id, bytes.slice(0));
  }
  async getMedia(id: string) {
    return this.media.get(id);
  }
  async getMediaBytes(id: string) {
    return this.mediaBytes.get(id);
  }
  async listMedia() {
    return [...this.media.values()].sort((a, b) => b.addedAt - a.addedAt);
  }
  async deleteMedia(id: string) {
    this.media.delete(id);
    this.mediaBytes.delete(id);
  }
  async saveLesson<T extends { id: string }>(lesson: T) {
    this.lessons.set(lesson.id, structuredClone(lesson));
  }
  async getLyrics<T>(songId: string) {
    return this.analysis.get(analysisKey(songId, 'lyrics'))?.data as T | undefined;
  }
  async setLyrics<T>(songId: string, lyrics: T | undefined) {
    const key = analysisKey(songId, 'lyrics');
    if (lyrics === undefined) this.analysis.delete(key);
    else this.analysis.set(key, { key, songId, kind: 'lyrics', data: structuredClone(lyrics), updatedAt: Date.now() });
  }
  async getLesson<T>(id: string) {
    return this.lessons.get(id) as T | undefined;
  }
  async listLessons<T>() {
    return [...this.lessons.values()].sort((a, b) => ((b as { updatedAt?: number }).updatedAt ?? 0) - ((a as { updatedAt?: number }).updatedAt ?? 0)) as T[];
  }
  async deleteLesson(id: string) {
    this.lessons.delete(id);
  }
  async getAnalysis<T>(songId: string) {
    return this.analysis.get(analysisKey(songId, 'result'))?.data as T | undefined;
  }
  async setAnalysis<T>(songId: string, result: T) {
    this.analysis.set(analysisKey(songId, 'result'), { key: analysisKey(songId, 'result'), songId, kind: 'result', data: structuredClone(result), updatedAt: Date.now() });
  }
  async getAnalysisReview<T>(songId: string) {
    return this.analysis.get(analysisKey(songId, 'review'))?.data as T | undefined;
  }
  async setAnalysisReview<T>(songId: string, review: T | undefined) {
    const key = analysisKey(songId, 'review');
    if (review === undefined) this.analysis.delete(key);
    else this.analysis.set(key, { key, songId, kind: 'review', data: structuredClone(review), updatedAt: Date.now() });
  }
  async saveSong<T>(song: SavedSong<T>) {
    this.songs.set(song.id, song as SavedSong);
    return song;
  }
  async getSong<T>(id: string) {
    return this.songs.get(id) as SavedSong<T> | undefined;
  }
  async findByHash<T>(hash: string) {
    return [...this.songs.values()].find((s) => s.hash === hash) as SavedSong<T> | undefined;
  }
  async listSongs<T>() {
    return [...this.songs.values()].sort((a, b) => b.addedAt - a.addedAt) as SavedSong<T>[];
  }
  async deleteSong(id: string) {
    this.songs.delete(id);
    this.positions.delete(id);
    this.events = this.events.filter((e) => e.songId !== id);
    for (const [k, o] of this.overrides) if (o.songId === id) this.overrides.delete(k);
    for (const [k, o] of this.analysis) if (o.songId === id) this.analysis.delete(k);
  }
  async getDrops(songId: string) {
    return (await this.getOverride(songId, DROPS))?.add ?? [];
  }
  async setDrops(songId: string, drops: number[]) {
    await this.setOverride(songId, DROPS, { add: [...drops].sort((a, b) => a - b), remove: [] });
  }
  async getOverride(songId: string, size: string) {
    return this.overrides.get(overrideKey(songId, size));
  }
  async setOverride(songId: string, size: string, edits: { add: number[]; remove: number[] }) {
    const key = overrideKey(songId, size);
    if (!edits.add.length && !edits.remove.length) this.overrides.delete(key);
    else this.overrides.set(key, { key, songId, size, add: [...edits.add], remove: [...edits.remove], updatedAt: Date.now() });
  }
  async setPosition(p: Position) {
    this.positions.set(p.songId, p);
  }
  async getPosition(songId: string) {
    return this.positions.get(songId);
  }
  async listPositions() {
    return [...this.positions.values()].sort((a, b) => b.at - a.at);
  }
  async logEvent(e: Omit<LearnerEvent, 'id'>) {
    const row = { ...e, id: newId() };
    this.events.push(row);
    return row;
  }
  async listEvents(songId: string) {
    return this.events.filter((e) => e.songId === songId).sort((a, b) => a.at - b.at);
  }
}

export class IndexedDbLibraryStore implements LibraryStore {
  private db: Promise<IDBDatabase>;
  constructor(idb: IDBFactory = indexedDB) {
    this.db = openDb(idb);
  }
  private async store(name: string, mode: IDBTransactionMode) {
    return (await this.db).transaction(name, mode).objectStore(name);
  }
  async saveSong<T>(song: SavedSong<T>) {
    await req((await this.store('songs', 'readwrite')).put(song));
    return song;
  }
  async getSong<T>(id: string) {
    return (await req((await this.store('songs', 'readonly')).get(id))) as SavedSong<T> | undefined;
  }
  async findByHash<T>(hash: string) {
    const rows = await req((await this.store('songs', 'readonly')).index('hash').getAll(hash));
    return rows[0] as SavedSong<T> | undefined;
  }
  async listSongs<T>() {
    const rows = (await req((await this.store('songs', 'readonly')).getAll())) as SavedSong<T>[];
    return rows.sort((a, b) => b.addedAt - a.addedAt);
  }
  async deleteSong(id: string) {
    const db = await this.db;
    const tx = db.transaction(['songs', 'positions', 'events', 'overrides', 'analysis'], 'readwrite');
    tx.objectStore('songs').delete(id);
    tx.objectStore('positions').delete(id);
    const ev = tx.objectStore('events');
    const keys = await req(ev.index('songId').getAllKeys(id));
    for (const k of keys) ev.delete(k);
    const ov = tx.objectStore('overrides');
    for (const k of await req(ov.index('songId').getAllKeys(id))) ov.delete(k);
    const an = tx.objectStore('analysis');
    for (const k of await req(an.index('songId').getAllKeys(id))) an.delete(k);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async setPosition(p: Position) {
    await req((await this.store('positions', 'readwrite')).put(p));
  }
  async getPosition(songId: string) {
    return (await req((await this.store('positions', 'readonly')).get(songId))) as Position | undefined;
  }
  async listPositions() {
    const rows = (await req((await this.store('positions', 'readonly')).getAll())) as Position[];
    return rows.sort((a, b) => b.at - a.at);
  }
  async logEvent(e: Omit<LearnerEvent, 'id'>) {
    const row = { ...e, id: newId() };
    await req((await this.store('events', 'readwrite')).put(row));
    return row;
  }
  async getDrops(songId: string) {
    return (await this.getOverride(songId, DROPS))?.add ?? [];
  }
  async setDrops(songId: string, drops: number[]) {
    await this.setOverride(songId, DROPS, { add: [...drops].sort((a, b) => a - b), remove: [] });
  }
  async getOverride(songId: string, size: string) {
    return (await req((await this.store('overrides', 'readonly')).get(overrideKey(songId, size)))) as SectionOverride | undefined;
  }
  async setOverride(songId: string, size: string, edits: { add: number[]; remove: number[] }) {
    const store = await this.store('overrides', 'readwrite');
    const key = overrideKey(songId, size);
    if (!edits.add.length && !edits.remove.length) await req(store.delete(key));
    else await req(store.put({ key, songId, size, add: [...edits.add], remove: [...edits.remove], updatedAt: Date.now() }));
  }
  async listEvents(songId: string) {
    const rows = (await req((await this.store('events', 'readonly')).index('songId').getAll(songId))) as LearnerEvent[];
    return rows.sort((a, b) => a.at - b.at);
  }
  async saveLesson<T extends { id: string }>(lesson: T) {
    await req((await this.store('lessons', 'readwrite')).put(lesson));
  }
  async listOverrides() {
    return (await req((await this.store('overrides', 'readonly')).getAll())) as SectionOverride[];
  }
  async listAnalysisRows<T>(kind: 'lyrics' | 'review') {
    const rows = (await req((await this.store('analysis', 'readonly')).getAll())) as AnalysisRow[];
    return rows.filter((r) => r.kind === kind).map((r) => ({ songId: r.songId, data: r.data as T }));
  }
  async addMetric<T extends { id: string }>(event: T) {
    await req((await this.store('metrics', 'readwrite')).put(event));
  }
  async listMetrics<T>() {
    const rows = (await req((await this.store('metrics', 'readonly')).getAll())) as T[];
    return rows.sort((a, b) => ((a as { at: number }).at ?? 0) - ((b as { at: number }).at ?? 0));
  }
  async clearMetrics() {
    await req((await this.store('metrics', 'readwrite')).clear());
  }
  async getKv<T>(key: string) {
    return ((await req((await this.store('kv', 'readonly')).get(key))) as { value: T } | undefined)?.value;
  }
  async setKv<T>(key: string, value: T | undefined) {
    const store = await this.store('kv', 'readwrite');
    if (value === undefined) await req(store.delete(key));
    else await req(store.put({ key, value }));
  }
  async saveMedia(meta: SavedMedia, bytes?: ArrayBuffer) {
    const db = await this.db;
    const tx = db.transaction(['media', 'mediaBytes'], 'readwrite');
    tx.objectStore('media').put(meta);
    if (bytes) tx.objectStore('mediaBytes').put({ id: meta.id, bytes });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async getMedia(id: string) {
    return (await req((await this.store('media', 'readonly')).get(id))) as SavedMedia | undefined;
  }
  async getMediaBytes(id: string) {
    const row = (await req((await this.store('mediaBytes', 'readonly')).get(id))) as { bytes: ArrayBuffer } | undefined;
    return row?.bytes;
  }
  async listMedia() {
    const rows = (await req((await this.store('media', 'readonly')).getAll())) as SavedMedia[];
    return rows.sort((a, b) => b.addedAt - a.addedAt);
  }
  async deleteMedia(id: string) {
    const db = await this.db;
    const tx = db.transaction(['media', 'mediaBytes'], 'readwrite');
    tx.objectStore('media').delete(id);
    tx.objectStore('mediaBytes').delete(id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async getLesson<T>(id: string) {
    return (await req((await this.store('lessons', 'readonly')).get(id))) as T | undefined;
  }
  async listLessons<T>() {
    const rows = (await req((await this.store('lessons', 'readonly')).getAll())) as T[];
    return rows.sort((a, b) => ((b as { updatedAt?: number }).updatedAt ?? 0) - ((a as { updatedAt?: number }).updatedAt ?? 0));
  }
  async deleteLesson(id: string) {
    await req((await this.store('lessons', 'readwrite')).delete(id));
  }
  private async getRow(songId: string, kind: AnalysisRow['kind']) {
    return (await req((await this.store('analysis', 'readonly')).get(analysisKey(songId, kind)))) as AnalysisRow | undefined;
  }
  private async putRow(songId: string, kind: AnalysisRow['kind'], data: unknown) {
    const store = await this.store('analysis', 'readwrite');
    const key = analysisKey(songId, kind);
    if (data === undefined) await req(store.delete(key));
    else await req(store.put({ key, songId, kind, data, updatedAt: Date.now() }));
  }
  async getAnalysis<T>(songId: string) {
    return (await this.getRow(songId, 'result'))?.data as T | undefined;
  }
  async getLyrics<T>(songId: string) {
    return (await this.getRow(songId, 'lyrics'))?.data as T | undefined;
  }
  async setLyrics<T>(songId: string, lyrics: T | undefined) {
    await this.putRow(songId, 'lyrics', lyrics);
  }
  async setAnalysis<T>(songId: string, result: T) {
    await this.putRow(songId, 'result', result);
  }
  async getAnalysisReview<T>(songId: string) {
    return (await this.getRow(songId, 'review'))?.data as T | undefined;
  }
  async setAnalysisReview<T>(songId: string, review: T | undefined) {
    await this.putRow(songId, 'review', review);
  }
}

export function openLibraryStore(): LibraryStore {
  // the desktop app's SQLite file, when its backend is installed
  const doc = docBackend();
  if (doc) return new DocLibraryStore(doc);
  try {
    if (hasIndexedDb()) return new IndexedDbLibraryStore();
  } catch {
    /* blocked storage */
  }
  return new MemoryLibraryStore();
}

/** FNV-1a 64-bit (as hex), used when SubtleCrypto is unavailable (plain-http LAN pages) */
export function fnv1a64(bytes: Uint8Array): string {
  let h = 0xcbf29ce484222325n;
  const p = 0x100000001b3n;
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * p) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

/** SHA-256 hex via SubtleCrypto (secure contexts), else FNV-1a */
export async function contentHash(buf: ArrayBuffer): Promise<string> {
  const subtle = (globalThis.crypto as Crypto | undefined)?.subtle;
  if (subtle) {
    try {
      const d = new Uint8Array(await subtle.digest('SHA-256', buf));
      return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      /* fall through */
    }
  }
  return `fnv-${fnv1a64(new Uint8Array(buf))}`;
}
