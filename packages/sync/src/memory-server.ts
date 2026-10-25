/**
 * Reference server (in memory): the sync rules in one small place. The simulation tests run the
 * engine against it; services/api implements the same rules over a database.
 */
import { docKey, policyOf, type Op, type OpResult, type PullResult, type ServerDoc, type Transport } from './protocol';

export class MemorySyncServer {
  private docs = new Map<string, ServerDoc>();
  private seen = new Map<string, OpResult>();
  private seq = 0;
  /** every accepted versioned value, for tests: nothing a client wrote may be silently dropped */
  readonly history: { kind: string; id: string; rev: number; data: unknown }[] = [];

  apply(ops: Op[]): OpResult[] {
    return ops.map((op) => {
      const prev = this.seen.get(op.opId);
      if (prev) return prev.status === 'conflict' ? prev : { opId: op.opId, status: 'duplicate', rev: prev.rev };
      const r = this.applyOne(op);
      this.seen.set(op.opId, r);
      return r;
    });
  }

  private applyOne(op: Op): OpResult {
    const key = docKey(op.kind, op.id);
    const cur = this.docs.get(key);
    const policy = policyOf(op.kind);
    if (policy === 'append' || policy === 'immutable') {
      if (cur) return { opId: op.opId, status: 'duplicate', rev: cur.rev };
      const doc: ServerDoc = { kind: op.kind, id: op.id, rev: 1, seq: ++this.seq, data: op.data };
      this.docs.set(key, doc);
      return { opId: op.opId, status: 'accepted', rev: 1 };
    }
    if (policy === 'fields') {
      const fields = { ...(cur?.fields ?? {}) };
      let changed = !cur;
      for (const [f, v] of Object.entries(op.fields ?? {}))
        if (!fields[f] || v.hlc > fields[f].hlc) {
          fields[f] = v;
          changed = true;
        }
      if (!changed) return { opId: op.opId, status: 'accepted', rev: cur!.rev };
      const doc: ServerDoc = { kind: op.kind, id: op.id, rev: (cur?.rev ?? 0) + 1, seq: ++this.seq, fields };
      this.docs.set(key, doc);
      return { opId: op.opId, status: 'accepted', rev: doc.rev };
    }
    // versioned
    const curRev = cur?.rev ?? 0;
    const followsOwn = !!op.baseOp && cur?.lastOp === op.baseOp;
    if ((op.baseRev ?? 0) !== curRev && !followsOwn) return { opId: op.opId, status: 'conflict', server: structuredClone(cur ?? { kind: op.kind, id: op.id, rev: 0, seq: 0, deleted: true }) };
    const doc: ServerDoc = { kind: op.kind, id: op.id, rev: curRev + 1, seq: ++this.seq, data: op.deleted ? undefined : op.data, deleted: op.deleted || undefined, lastOp: op.opId };
    this.docs.set(key, doc);
    this.history.push({ kind: op.kind, id: op.id, rev: doc.rev, data: doc.data });
    return { opId: op.opId, status: 'accepted', rev: doc.rev };
  }

  pull(cursor: number, limit: number): PullResult {
    const all = [...this.docs.values()].filter((d) => d.seq > cursor).sort((a, b) => a.seq - b.seq);
    const changes = all.slice(0, limit).map((d) => structuredClone(d));
    return { changes, cursor: changes.length ? changes[changes.length - 1].seq : cursor, more: all.length > limit };
  }

  /** everything, for test assertions */
  snapshot(): ServerDoc[] {
    return [...this.docs.values()].map((d) => structuredClone(d));
  }
}

/**
 * A transport to a MemorySyncServer whose network can fail: before the request (nothing applied),
 * or after the server applied it but before the reply arrives (the client must retry safely).
 */
export class FlakyTransport implements Transport {
  /** probability of each failure kind, and a deterministic random source */
  constructor(
    private readonly server: MemorySyncServer,
    private readonly opts: { failBefore?: number; failAfter?: number; random?: () => number } = {},
  ) {}
  online = true;
  private roll(p = 0) {
    return (this.opts.random ?? Math.random)() < p;
  }
  async push(ops: Op[]) {
    if (!this.online || this.roll(this.opts.failBefore)) throw new Error('network: request lost');
    const res = this.server.apply(structuredClone(ops).map(({ sent, ...o }) => o));
    if (this.roll(this.opts.failAfter)) throw new Error('network: reply lost');
    return structuredClone(res);
  }
  async pull(cursor: number, limit: number) {
    if (!this.online || this.roll(this.opts.failBefore)) throw new Error('network: request lost');
    return this.server.pull(cursor, limit);
  }
}
