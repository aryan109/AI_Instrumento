/**
 * Client sync engine (plan X4): a local replica of every synced document plus an operation log of
 * the writes not yet acknowledged. The app writes through `write` / `setField` / `append` and
 * listens to `onRemote` for changes from other devices.
 *
 * sync() = pull → push → pull. Ops leave the log only when the server acknowledged them, and the
 * server applies each op id once, so a sync interrupted at any point resumes safely (retry with
 * exponential backoff). A versioned write the server rejects becomes a Conflict that keeps both
 * versions until the user chooses.
 */
import { HybridClock } from './hlc';
import { docKey, policyOf, type FieldValue, type Kind, type Op, type ServerDoc, type Transport } from './protocol';

export interface LocalDoc {
  kind: Kind;
  id: string;
  /** last revision known from the server (0 = never synced) */
  rev: number;
  data?: unknown;
  deleted?: boolean;
  fields?: Record<string, FieldValue>;
}

export interface Conflict {
  /** stable id for the UI */
  key: string;
  kind: Kind;
  id: string;
  mine: { data?: unknown; deleted?: boolean };
  theirs: { rev: number; data?: unknown; deleted?: boolean };
  at: number;
}

export type Resolution = 'mine' | 'theirs' | 'both';

/** persisted state (the app keeps it in IndexedDB; tests keep it in memory) */
export interface EngineState {
  clientId: string;
  docs: Record<string, LocalDoc>;
  ops: Op[];
  conflicts: Conflict[];
  cursor: number;
  lastSyncAt: number | null;
  opSeq: number;
}

export interface EngineOptions {
  clientId: string;
  transport: Transport;
  /** device clock (tests skew it) */
  wall?: () => number;
  /** waits between retries (tests make it instant) */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  state?: EngineState;
  /** called after every change of state, to persist it */
  persist?: (s: EngineState) => void | Promise<void>;
  batch?: number;
}

export interface RemoteChange {
  kind: Kind;
  id: string;
  data?: unknown;
  deleted?: boolean;
  fields?: Record<string, unknown>;
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  conflicts: number;
  attempts: number;
}

const BACKOFF_BASE = 500;
const BACKOFF_MAX = 60_000;

export class SyncEngine {
  readonly clientId: string;
  private s: EngineState;
  private clock: HybridClock;
  private listeners = new Set<(c: RemoteChange) => void>();
  private running: Promise<SyncReport> | null = null;

  constructor(private readonly o: EngineOptions) {
    this.clientId = o.clientId;
    this.s = o.state ?? { clientId: o.clientId, docs: {}, ops: [], conflicts: [], cursor: 0, lastSyncAt: null, opSeq: 0 };
    this.clock = new HybridClock(o.clientId, o.wall);
    // a restarted engine moves its clock past everything it wrote or saw
    for (const d of Object.values(this.s.docs)) for (const f of Object.values(d.fields ?? {})) this.clock.observe(f.hlc);
  }

  // ---------------------------------------------------------------- status

  get pendingCount() {
    return this.s.ops.length;
  }
  get conflicts(): readonly Conflict[] {
    return this.s.conflicts;
  }
  get lastSyncAt() {
    return this.s.lastSyncAt;
  }
  get state(): EngineState {
    return structuredClone(this.s);
  }
  get(kind: Kind, id: string): LocalDoc | undefined {
    return this.s.docs[docKey(kind, id)];
  }
  /** the current value of a fields document as a plain object */
  fieldsOf(kind: Kind, id: string): Record<string, unknown> {
    const f = this.get(kind, id)?.fields ?? {};
    return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.v]));
  }
  all(kind: Kind): LocalDoc[] {
    return Object.values(this.s.docs).filter((d) => d.kind === kind);
  }
  onRemote(fn: (c: RemoteChange) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  // ---------------------------------------------------------------- local writes

  private nextOpId() {
    return `${this.clientId}.${++this.s.opSeq}`;
  }
  private save() {
    void this.o.persist?.(this.s);
  }

  /** an append-only record (a practice attempt) or an immutable one (a song) */
  append(kind: Kind, id: string, data: unknown) {
    const p = policyOf(kind);
    if (p !== 'append' && p !== 'immutable') throw new Error(`${kind} is not append-only`);
    const key = docKey(kind, id);
    if (this.s.docs[key]) return; // write-once
    this.s.docs[key] = { kind, id, rev: 0, data };
    this.s.ops.push({ opId: this.nextOpId(), kind, id, data });
    this.save();
  }

  /** settings: each field is last-writer-wins on its own */
  setFields(kind: Kind, id: string, values: Record<string, unknown>) {
    if (policyOf(kind) !== 'fields') throw new Error(`${kind} is not a fields document`);
    const key = docKey(kind, id);
    const doc = (this.s.docs[key] ??= { kind, id, rev: 0, fields: {} });
    const written: Record<string, FieldValue> = {};
    for (const [f, v] of Object.entries(values)) {
      const fv = { v, hlc: this.clock.now() };
      doc.fields![f] = fv;
      written[f] = fv;
    }
    // coalesce with a pending op for the same document, unless that op is already in flight
    const pending = this.s.ops.find((o) => o.kind === kind && o.id === id && !o.sent);
    if (pending) pending.fields = { ...pending.fields, ...written };
    else this.s.ops.push({ opId: this.nextOpId(), kind, id, fields: written });
    this.save();
  }

  /** a versioned document (lesson, section edits, lyrics …): put or delete */
  write(kind: Kind, id: string, data: unknown, deleted = false) {
    if (policyOf(kind) !== 'versioned') throw new Error(`${kind} is not versioned`);
    const key = docKey(kind, id);
    const doc = (this.s.docs[key] ??= { kind, id, rev: 0 });
    doc.data = deleted ? undefined : data;
    doc.deleted = deleted || undefined;
    const mine = this.s.ops.filter((o) => o.kind === kind && o.id === id);
    const last = mine[mine.length - 1];
    if (last && !last.sent) {
      last.data = doc.data;
      last.deleted = doc.deleted;
    } else if (last) {
      // the earlier write is in flight (maybe applied, reply not yet back): follow it
      this.s.ops.push({ opId: this.nextOpId(), kind, id, baseRev: last.baseRev, baseOp: last.opId, data: doc.data, deleted: doc.deleted });
    } else this.s.ops.push({ opId: this.nextOpId(), kind, id, baseRev: doc.rev, data: doc.data, deleted: doc.deleted });
    this.save();
  }

  // ---------------------------------------------------------------- sync

  /** one attempt; throws on a network error (nothing is lost, the log is kept) */
  async syncOnce(): Promise<Omit<SyncReport, 'attempts'>> {
    let pulled = await this.pullAll();
    const { pushed, conflicts } = await this.pushAll();
    pulled += await this.pullAll();
    this.s.lastSyncAt = (this.o.wall ?? Date.now)();
    this.save();
    return { pushed, pulled, conflicts };
  }

  /** retry with exponential backoff (and jitter) until it works or `maxAttempts` is reached */
  sync(maxAttempts = 6): Promise<SyncReport> {
    if (this.running) return this.running;
    this.running = (async () => {
      const sleep = this.o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
      const rnd = this.o.random ?? Math.random;
      let lastErr: unknown;
      for (let a = 1; a <= maxAttempts; a++) {
        try {
          return { ...(await this.syncOnce()), attempts: a };
        } catch (e) {
          lastErr = e;
          if (a < maxAttempts) await sleep(Math.min(BACKOFF_MAX, BACKOFF_BASE * 2 ** (a - 1)) * (0.5 + rnd() / 2));
        }
      }
      throw lastErr;
    })().finally(() => (this.running = null));
    return this.running;
  }

  private async pullAll(): Promise<number> {
    let n = 0;
    for (;;) {
      const r = await this.o.transport.pull(this.s.cursor, this.o.batch ?? 200);
      for (const d of r.changes) this.applyRemote(d);
      n += r.changes.length;
      this.s.cursor = r.cursor;
      this.save();
      if (!r.more) return n;
    }
  }

  private applyRemote(d: ServerDoc) {
    const key = docKey(d.kind, d.id);
    const local = this.s.docs[key];
    const policy = policyOf(d.kind);
    if (policy === 'fields') {
      const fields = { ...(local?.fields ?? {}) };
      const changed: Record<string, unknown> = {};
      for (const [f, v] of Object.entries(d.fields ?? {})) {
        this.clock.observe(v.hlc);
        if (!fields[f] || v.hlc > fields[f].hlc) {
          fields[f] = v;
          changed[f] = v.v;
        }
      }
      this.s.docs[key] = { kind: d.kind, id: d.id, rev: d.rev, fields };
      if (Object.keys(changed).length) this.emit({ kind: d.kind, id: d.id, fields: changed });
      return;
    }
    if (policy === 'append' || policy === 'immutable') {
      if (!local) this.emit({ kind: d.kind, id: d.id, data: d.data });
      this.s.docs[key] = { kind: d.kind, id: d.id, rev: d.rev, data: d.data };
      return;
    }
    // versioned: a pending local write wins locally until the push decides (conflict if needed)
    if (this.s.ops.some((o) => o.kind === d.kind && o.id === d.id)) return;
    if (this.s.conflicts.some((c) => c.kind === d.kind && c.id === d.id)) {
      // the other side moved on again: the conflict now compares with the newest version
      const c = this.s.conflicts.find((x) => x.kind === d.kind && x.id === d.id)!;
      c.theirs = { rev: d.rev, data: d.data, deleted: d.deleted };
      return;
    }
    if (local && local.rev >= d.rev) return;
    this.s.docs[key] = { kind: d.kind, id: d.id, rev: d.rev, data: d.data, deleted: d.deleted };
    this.emit({ kind: d.kind, id: d.id, data: d.data, deleted: d.deleted });
  }

  private async pushAll(): Promise<{ pushed: number; conflicts: number }> {
    let pushed = 0;
    let conflicts = 0;
    const size = this.o.batch ?? 100;
    while (this.s.ops.length) {
      const batch = this.s.ops.slice(0, size);
      for (const op of batch) op.sent = true;
      this.save();
      const results = await this.o.transport.push(batch.map(({ sent, ...o }) => o));
      const byId = new Map(results.map((r) => [r.opId, r]));
      for (const op of batch) {
        const r = byId.get(op.opId);
        if (!r) continue;
        this.s.ops = this.s.ops.filter((o) => o.opId !== op.opId);
        const key = docKey(op.kind, op.id);
        if (r.status === 'conflict') {
          conflicts++;
          // later writes that followed this one belong to the same conflict: "mine" is the newest
          const followers = this.s.ops.filter((o) => o.kind === op.kind && o.id === op.id);
          const newest = followers[followers.length - 1] ?? op;
          this.s.ops = this.s.ops.filter((o) => !(o.kind === op.kind && o.id === op.id));
          this.s.conflicts = this.s.conflicts.filter((c) => c.key !== key);
          this.s.conflicts.push({ key, kind: op.kind, id: op.id, mine: { data: newest.data, deleted: newest.deleted }, theirs: { rev: r.server.rev, data: r.server.data, deleted: r.server.deleted }, at: (this.o.wall ?? Date.now)() });
        } else {
          pushed++;
          const doc = this.s.docs[key];
          if (doc) doc.rev = Math.max(doc.rev, r.rev);
          // a follower of this op is now simply based on the revision it made
          for (const f of this.s.ops) if (f.baseOp === op.opId) f.baseRev = r.rev;
        }
      }
      this.save();
      if (batch.every((op) => !byId.has(op.opId))) break; // server answered none: stop, retry later
    }
    return { pushed, conflicts };
  }

  /**
   * Settle a conflict. mine: write my version over theirs (based on their revision); theirs: take
   * the other device's version; both: keep theirs under the id and mine as a copy next to it.
   */
  resolve(key: string, how: Resolution): { copyId?: string } {
    const c = this.s.conflicts.find((x) => x.key === key);
    if (!c) return {};
    this.s.conflicts = this.s.conflicts.filter((x) => x.key !== key);
    const dk = docKey(c.kind, c.id);
    let copyId: string | undefined;
    if (how === 'mine') {
      this.s.docs[dk] = { kind: c.kind, id: c.id, rev: c.theirs.rev, data: c.mine.data, deleted: c.mine.deleted };
      this.s.ops.push({ opId: this.nextOpId(), kind: c.kind, id: c.id, baseRev: c.theirs.rev, data: c.mine.data, deleted: c.mine.deleted });
    } else {
      this.s.docs[dk] = { kind: c.kind, id: c.id, rev: c.theirs.rev, data: c.theirs.data, deleted: c.theirs.deleted };
      this.emit({ kind: c.kind, id: c.id, data: c.theirs.data, deleted: c.theirs.deleted });
      if (how === 'both' && !c.mine.deleted) {
        copyId = `${c.id}~${this.clientId}-${this.s.opSeq + 1}`;
        this.s.docs[docKey(c.kind, copyId)] = { kind: c.kind, id: copyId, rev: 0, data: c.mine.data };
        this.s.ops.push({ opId: this.nextOpId(), kind: c.kind, id: copyId, baseRev: 0, data: c.mine.data });
        this.emit({ kind: c.kind, id: copyId, data: c.mine.data });
      }
    }
    this.save();
    return { copyId };
  }

  private emit(c: RemoteChange) {
    for (const fn of this.listeners) fn(c);
  }
}
