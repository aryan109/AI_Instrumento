/**
 * Learning results, stored on this device (IndexedDB in browsers, in-memory elsewhere).
 * Local-first per Master Doc §10–11: nothing here touches the network.
 */

export type LearnMode = 'learn' | 'practise' | 'test';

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
}

const DB = 'keysutra';
const STORE = 'results';
const VERSION = 1;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export class IndexedDbResultsStore implements ResultsStore {
  private db: Promise<IDBDatabase>;

  constructor(private readonly idb: IDBFactory = indexedDB) {
    this.db = new Promise((resolve, reject) => {
      const open = this.idb.open(DB, VERSION);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('songId', 'songId');
        }
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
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
}

/** IndexedDB when available (browsers), otherwise in-memory (tests, SSR). */
export function openResultsStore(): ResultsStore {
  try {
    if (typeof indexedDB !== 'undefined') return new IndexedDbResultsStore();
  } catch {
    /* private mode / blocked storage */
  }
  return new MemoryResultsStore();
}
