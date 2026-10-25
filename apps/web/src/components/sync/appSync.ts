/**
 * Sync for the web app (plan X4, X7). Off unless the learner turns it on. When on, each sync:
 *   1. compares this device's stores with the sync engine's copy and records what changed
 *      (results, lessons, section edits and drop markers, lyrics, analysis reviews, positions,
 *      Learn settings, imported songs — the song file goes to the object store first)
 *   2. runs the engine (pull → push → pull, retried with backoff)
 *   3. writes what other devices changed back into the stores
 * Recordings (C6.4) stay on the device for now: they can be hundreds of MB.
 */
import { HttpTransport, SyncEngine, devLogin, type EngineState, type RemoteChange } from '@keysutra/sync';
import type { Lesson, Timeline } from '@keysutra/timeline-schema';
import { openLibraryStore, openResultsStore, type LearnResult, type LibraryStore, type Position, type ResultsStore } from '@keysutra/storage';
import { importMidi } from '../learn/songs';

const CFG_KEY = 'keysutra.sync';
const PREFS_KEY = 'keysutra.learn.prefs';
const STATE_KEY = 'sync-engine';

export interface SyncConfig {
  enabled: boolean;
  base: string;
  token?: string;
  email?: string;
  clientId: string;
}

export function loadSyncConfig(): SyncConfig {
  try {
    const c = JSON.parse(localStorage.getItem(CFG_KEY) ?? '{}') as Partial<SyncConfig>;
    return { enabled: false, base: 'http://127.0.0.1:8100', clientId: `web-${Math.random().toString(36).slice(2, 8)}`, ...c };
  } catch {
    return { enabled: false, base: 'http://127.0.0.1:8100', clientId: `web-${Math.random().toString(36).slice(2, 8)}` };
  }
}

export function saveSyncConfig(c: SyncConfig) {
  localStorage.setItem(CFG_KEY, JSON.stringify(c));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

async function sha256Hex(buf: ArrayBuffer): Promise<string | null> {
  const subtle = (globalThis.crypto as Crypto | undefined)?.subtle;
  if (!subtle) return null;
  const d = new Uint8Array(await subtle.digest('SHA-256', buf));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class AppSync {
  private constructor(
    readonly engine: SyncEngine,
    readonly cfg: SyncConfig,
    private readonly lib: LibraryStore,
    private readonly results: ResultsStore,
  ) {
    engine.onRemote((c) => void this.apply(c));
  }

  static async open(cfg = loadSyncConfig(), lib = openLibraryStore(), results = openResultsStore()): Promise<AppSync | null> {
    if (!cfg.enabled || !cfg.token) return null;
    const state = await lib.getKv<EngineState>(STATE_KEY);
    let pending: ReturnType<typeof setTimeout> | null = null;
    const engine = new SyncEngine({
      clientId: cfg.clientId,
      transport: new HttpTransport(cfg.base, () => cfg.token ?? null),
      state: state && state.clientId === cfg.clientId ? state : undefined,
      persist: (s) => {
        if (pending) clearTimeout(pending);
        pending = setTimeout(() => void lib.setKv(STATE_KEY, s), 200);
      },
    });
    return new AppSync(engine, cfg, lib, results);
  }

  static async signIn(base: string, email: string): Promise<SyncConfig> {
    const { token } = await devLogin(base, email);
    const cfg = { ...loadSyncConfig(), enabled: true, base, email, token };
    saveSyncConfig(cfg);
    return cfg;
  }

  /** forget sync on this device (the data on the device stays) */
  static async signOut() {
    const cfg = loadSyncConfig();
    saveSyncConfig({ ...cfg, enabled: false, token: undefined });
    await openLibraryStore().setKv(STATE_KEY, undefined);
  }

  // ---------------------------------------------------------------- 1. local → engine

  async collect(): Promise<void> {
    const e = this.engine;
    for (const r of await this.results.listAll()) e.append('attempt', r.id, r);
    for (const m of await this.lib.listMetrics<{ id: string }>()) e.append('event', m.id, m);
    for (const l of await this.lib.listLessons<Lesson>()) if (!same(e.get('lesson', l.id)?.data, l)) e.write('lesson', l.id, l);
    const localLessons = new Set((await this.lib.listLessons<Lesson>()).map((l) => l.id));
    for (const d of e.all('lesson')) if (!d.deleted && d.rev > 0 && !localLessons.has(d.id)) e.write('lesson', d.id, null, true);

    const overrides = await this.lib.listOverrides();
    for (const o of overrides) {
      const data = { songId: o.songId, size: o.size, add: o.add, remove: o.remove };
      if (!same(e.get('sectionEdits', o.key)?.data, data)) e.write('sectionEdits', o.key, data);
    }
    const ovKeys = new Set(overrides.map((o) => o.key));
    for (const d of e.all('sectionEdits')) if (!d.deleted && d.rev > 0 && !ovKeys.has(d.id)) e.write('sectionEdits', d.id, null, true);

    for (const [kind, rowKind] of [['lyrics', 'lyrics'], ['analysisReview', 'review']] as const) {
      const rows = await this.lib.listAnalysisRows(rowKind);
      for (const r of rows) if (!same(e.get(kind, r.songId)?.data, r.data)) e.write(kind, r.songId, r.data);
      const ids = new Set(rows.map((r) => r.songId));
      for (const d of e.all(kind)) if (!d.deleted && d.rev > 0 && !ids.has(d.id)) e.write(kind, d.id, null, true);
    }

    for (const p of await this.lib.listPositions()) {
      const current = e.fieldsOf('position', p.songId);
      const changed = Object.fromEntries(Object.entries(p).filter(([k, v]) => !same(current[k], v)));
      if (Object.keys(changed).length) e.setFields('position', p.songId, changed);
    }

    try {
      const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Record<string, unknown>;
      const current = e.fieldsOf('settings', 'learnPrefs');
      const changed = Object.fromEntries(Object.entries(prefs).filter(([k, v]) => !same(current[k], v)));
      if (Object.keys(changed).length) e.setFields('settings', 'learnPrefs', changed);
    } catch {
      /* no prefs yet */
    }

    // imported songs: the file goes to the object store, the document carries its key
    for (const s of await this.lib.listSongs<Timeline>()) {
      if (!s.bytes) continue;
      const key = /^[0-9a-f]{64}$/.test(s.hash) ? s.hash : await sha256Hex(s.bytes);
      if (!key || e.get('song', key)) continue;
      await this.upload(key, s.bytes);
      e.append('song', key, { title: s.title, sourceName: s.sourceName, size: s.size, key, provenance: s.provenance ?? 'import' });
    }
  }

  private async api<T>(path: string, init: RequestInit = {}): Promise<T> {
    const r = await fetch(`${this.cfg.base}${path}`, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.token}`, ...(init.headers ?? {}) } });
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json() as Promise<T>;
  }

  private async upload(key: string, bytes: ArrayBuffer) {
    const { url } = await this.api<{ url: string }>('/objects/presign', { method: 'POST', body: JSON.stringify({ method: 'PUT', key, size: bytes.byteLength, contentType: 'audio/midi' }) });
    const r = await fetch(`${this.cfg.base}${url}`, { method: 'PUT', body: bytes, headers: { 'content-type': 'audio/midi' } });
    if (!r.ok) throw new Error(`upload: ${r.status}`);
  }

  // ---------------------------------------------------------------- 3. engine → local

  private async apply(c: RemoteChange) {
    const lib = this.lib;
    switch (c.kind) {
      case 'attempt':
        if (c.data) await this.results.put(c.data as LearnResult);
        return;
      case 'event':
        if (c.data) await lib.addMetric(c.data as { id: string });
        return;
      case 'lesson': {
        if (c.deleted) return lib.deleteLesson(c.id);
        const l = c.data as Lesson;
        // a kept copy (conflict "keep both") becomes its own lesson
        if (c.id !== l.id) return lib.saveLesson({ ...l, id: c.id, title: `${l.title} (other device)` });
        return lib.saveLesson(l);
      }
      case 'sectionEdits': {
        const [songId, size] = c.id.split('|');
        const d = c.data as { add: number[]; remove: number[] } | undefined;
        return lib.setOverride(songId, size, c.deleted || !d ? { add: [], remove: [] } : { add: d.add, remove: d.remove });
      }
      case 'lyrics':
        return lib.setLyrics(c.id, c.deleted ? undefined : c.data);
      case 'analysisReview':
        return lib.setAnalysisReview(c.id, c.deleted ? undefined : c.data);
      case 'position': {
        const full = this.engine.fieldsOf('position', c.id) as unknown as Position;
        if (full.songId) await lib.setPosition(full);
        return;
      }
      case 'settings': {
        const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}');
        localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, ...(c.fields ?? {}) }));
        return;
      }
      case 'song': {
        const d = c.data as { key: string; sourceName: string };
        if (await lib.findByHash(d.key)) return;
        const { url } = await this.api<{ url: string }>('/objects/presign', { method: 'POST', body: JSON.stringify({ method: 'GET', key: d.key }) });
        const bytes = await (await fetch(`${this.cfg.base}${url}`)).arrayBuffer();
        await importMidi(new File([bytes], d.sourceName, { type: 'audio/midi' }), lib);
        return;
      }
    }
  }

  // ---------------------------------------------------------------- 2. run

  async run() {
    await this.collect();
    return this.engine.sync();
  }

  /** delete this account's data on the server (X7); the device keeps its own copy */
  async deleteCloudData() {
    await this.api('/me', { method: 'DELETE' });
    await AppSync.signOut();
  }
}
