/**
 * Learning results, stored on this device (IndexedDB in browsers, in-memory elsewhere).
 * Local-first per Master Doc §10–11: nothing here touches the network.
 */
import { openDb, req, hasIndexedDb } from './db';
import { DocResultsStore, docBackend } from './doc-store';

export type LearnMode = 'learn' | 'practise' | 'test' | 'rhythm';

export interface LearnResult {
  id: string;
  songId: string;
  songTitle: string;
  sectionIndex: number;
  /** last section of a bracketed range (== sectionIndex for one section) */
  toIndex?: number;
  /**
   * Stable range identity (first-last note ids, e.g. "n0-17"). Independent of the section size the
   * learner picked, so badges and history follow the notes, not the index. Older rows lack it.
   */
  rangeKey?: string;
  mode: LearnMode;
  /** test variant: "followMe" = the music waited for the learner (not counted for mastery) */
  variant?: 'followMe';
  /** follow-me: the learner's own speed relative to the written tempo */
  tempoRatio?: number;
  /** tempo scale used (1 = original) */
  tempo: number;
  /** epoch ms */
  at: number;
  durationSec: number;
  // test mode
  total?: number;
  correct?: number;
  early?: number;
  late?: number;
  missed?: number;
  wrong?: number;
  accuracy?: number;
  timing?: number;
  /** test: missed notes that were critical (phrase ends, downbeats, long notes) */
  criticalMissed?: number;
  /** test: ids of missed notes, to spot notes missed again and again */
  missedIds?: number[];
  /** test / rhythm: real-time offsets (ms, negative = early) of the matched presses */
  offsetsMs?: number[];
  /** rhythm mode: taps that matched no onset */
  extra?: number;
  // practise mode
  groupsTotal?: number;
  cleanGroups?: number;
  wrongPresses?: number;
  // learn mode
  loops?: number;
}

export interface ResultsStore {
  add(result: Omit<LearnResult, 'id'>): Promise<LearnResult>;
  list(songId: string): Promise<LearnResult[]>;
  clear(songId: string): Promise<void>;
  /** every result on the device (sync, X4) */
  listAll(): Promise<LearnResult[]>;
  /** store a result with its own id (a result synced from another device) */
  put(result: LearnResult): Promise<void>;
}

const newId = () => `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class MemoryResultsStore implements ResultsStore {
  private rows: LearnResult[] = [];
  async add(result: Omit<LearnResult, 'id'>) {
    const row = { ...result, id: newId() };
    this.rows.push(row);
    return row;
  }
  async list(songId: string) {
    return this.rows.filter((r) => r.songId === songId).sort((a, b) => a.at - b.at);
  }
  async clear(songId: string) {
    this.rows = this.rows.filter((r) => r.songId !== songId);
  }
  async listAll() {
    return [...this.rows].sort((a, b) => a.at - b.at);
  }
  async put(result: LearnResult) {
    this.rows = [...this.rows.filter((r) => r.id !== result.id), result];
  }
}

const STORE = 'results';

export class IndexedDbResultsStore implements ResultsStore {
  private db: Promise<IDBDatabase>;

  constructor(private readonly idb: IDBFactory = indexedDB) {
    this.db = openDb(this.idb);
  }

  private async tx(mode: IDBTransactionMode) {
    return (await this.db).transaction(STORE, mode).objectStore(STORE);
  }

  async add(result: Omit<LearnResult, 'id'>) {
    const row = { ...result, id: newId() };
    await req((await this.tx('readwrite')).put(row));
    return row;
  }

  async list(songId: string) {
    const rows = await req((await this.tx('readonly')).index('songId').getAll(songId));
    return (rows as LearnResult[]).sort((a, b) => a.at - b.at);
  }

  async clear(songId: string) {
    const store = await this.tx('readwrite');
    const keys = await req(store.index('songId').getAllKeys(songId));
    await Promise.all(keys.map((k) => req(store.delete(k))));
  }

  async listAll() {
    const rows = (await req((await this.tx('readonly')).getAll())) as LearnResult[];
    return rows.sort((a, b) => a.at - b.at);
  }

  async put(result: LearnResult) {
    await req((await this.tx('readwrite')).put(result));
  }
}

/** IndexedDB when available (browsers), otherwise in-memory (tests, SSR). */
export function openResultsStore(): ResultsStore {
  const doc = docBackend();
  if (doc) return new DocResultsStore(doc);
  try {
    if (hasIndexedDb()) return new IndexedDbResultsStore();
  } catch {
    /* private mode / blocked storage */
  }
  return new MemoryResultsStore();
}
