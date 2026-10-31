/**
 * Songs kept on this device: the video and its timeline, stored in IndexedDB (which, unlike the Cache
 * API, also works on the hub's plain http address). A kept song plays from the device, so it starts
 * at once, seeks instantly and does not need the Wi-Fi or the hub's video stream.
 */
import type { Timeline } from '@keysutra/timeline-schema';
import { hubFetch } from './hub-client';

export interface KeptSong {
  id: string;
  title: string;
  duration?: number;
  savedAt: number;
  bytes: number;
}

interface KeptRecord extends KeptSong {
  timeline: Timeline;
  video: Blob;
}

const DB = 'keysutra-play';
const STORE = 'songs';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('this browser cannot keep songs'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => (resolve(req.result), d.close());
        tx.onerror = tx.onabort = () => (reject(tx.error ?? req.error), d.close());
      }),
  );
}

/** what is kept, without loading the videos */
export async function listKept(): Promise<KeptSong[]> {
  const all = await run<KeptRecord[]>('readonly', (s) => s.getAll()).catch(() => []);
  return all.map(({ id, title, duration, savedAt, bytes }) => ({ id, title, duration, savedAt, bytes }));
}

export function getKept(id: string): Promise<KeptRecord | undefined> {
  return run<KeptRecord | undefined>('readonly', (s) => s.get(id)).catch(() => undefined);
}

export function forget(id: string): Promise<unknown> {
  return run('readwrite', (s) => s.delete(id));
}

/** download a song's video and timeline from the hub into this device; onProgress gets 0..1 */
export async function keep(song: { id: string; title: string; duration?: number }, onProgress: (f: number) => void): Promise<void> {
  const base = `/api/hub/renders/${song.id}`;
  const tr = await hubFetch(`${base}/timeline.json`);
  if (!tr?.ok) throw new Error(tr ? `timeline: ${tr.status}` : 'the hub cannot be reached');
  const tl = (await tr.json()) as Timeline;
  const res = await hubFetch(`${base}/video.mp4`);
  if (!res?.ok || !res.body) throw new Error(res ? `video: ${res.status}` : 'the hub cannot be reached');
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total) onProgress(got / total);
  }
  const video = new Blob(parts as BlobPart[], { type: 'video/mp4' });
  // ask the browser not to clear kept songs when space runs low (only granted on https)
  await navigator.storage?.persist?.().catch(() => false);
  await run('readwrite', (s) => s.put({ id: song.id, title: song.title, duration: song.duration, savedAt: Date.now(), bytes: video.size, timeline: tl, video } satisfies KeptRecord));
}

export const megabytes = (n: number) => `${Math.round(n / 1e6)} MB`;
