/**
 * The one on-device database ("keysutra", IndexedDB). Every store is created here so all adapters
 * agree on the schema version; upgrades only ever add stores or indexes (no data loss).
 *
 *   v1  results            learning attempts (index: songId)
 *   v2  songs              imported songs: timeline + original file bytes (index: hash)
 *       positions          where the learner left off, one row per song
 *       events             learner choices, e.g. accepting a tempo suggestion (index: songId)
 *   v3  overrides          manual section-boundary edits per song and section size (key: songId|size)
 *   v4  analysis           cached song analysis and the learner's review of it (key: songId|kind)
 *   v5  lessons            teacher-made lesson packages (C6.1), stored as their file contents
 *   v6  media, mediaBytes  imported audio / video (C6.4): metadata + edits, and the file itself apart
 *   v7  kv                 small device-local values, e.g. the sync engine's state (X4)
 *   v8  metrics            usage events recorded on this device (§14), unless the learner opted out
 */
export const DB_NAME = 'keysutra';
export const DB_VERSION = 8;

export function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function openDb(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = idb.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('results')) db.createObjectStore('results', { keyPath: 'id' }).createIndex('songId', 'songId');
      if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' }).createIndex('hash', 'hash');
      if (!db.objectStoreNames.contains('positions')) db.createObjectStore('positions', { keyPath: 'songId' });
      if (!db.objectStoreNames.contains('events')) db.createObjectStore('events', { keyPath: 'id' }).createIndex('songId', 'songId');
      if (!db.objectStoreNames.contains('overrides')) db.createObjectStore('overrides', { keyPath: 'key' }).createIndex('songId', 'songId');
      if (!db.objectStoreNames.contains('metrics')) db.createObjectStore('metrics', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('mediaBytes')) db.createObjectStore('mediaBytes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('lessons')) db.createObjectStore('lessons', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('analysis')) db.createObjectStore('analysis', { keyPath: 'key' }).createIndex('songId', 'songId');
    };
    open.onsuccess = () => {
      // an older tab must not block a newer schema: let go when another tab upgrades
      open.result.onversionchange = () => open.result.close();
      resolve(open.result);
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('Database upgrade blocked by another open tab'));
  });
}

export const hasIndexedDb = () => {
  try {
    return typeof indexedDB !== 'undefined';
  } catch {
    return false;
  }
};
