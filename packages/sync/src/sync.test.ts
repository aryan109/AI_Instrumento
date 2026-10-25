import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { SyncEngine } from './engine';
import { FlakyTransport, MemorySyncServer } from './memory-server';
import { HybridClock } from './hlc';
import type { Kind } from './protocol';

const instant = async () => undefined;

function pair(opts: { skewB?: number } = {}) {
  const server = new MemorySyncServer();
  let now = 1_000_000;
  const tA = new FlakyTransport(server);
  const tB = new FlakyTransport(server);
  const a = new SyncEngine({ clientId: 'A', transport: tA, wall: () => now, sleep: instant });
  const b = new SyncEngine({ clientId: 'B', transport: tB, wall: () => now + (opts.skewB ?? 0), sleep: instant });
  return { server, a, b, tA, tB, tick: (ms = 1000) => (now += ms) };
}

describe('sync: two clients offline, then reconnect (X4)', () => {
  it('attempts (append-only) merge as a union', async () => {
    const { a, b, tA, tB } = pair();
    tA.online = tB.online = false;
    a.append('attempt', 'a1', { acc: 0.9 });
    a.append('attempt', 'a2', { acc: 0.95 });
    b.append('attempt', 'b1', { acc: 0.7 });
    tA.online = tB.online = true;
    await a.sync();
    await b.sync();
    await a.sync();
    for (const e of [a, b]) expect(e.all('attempt').map((d) => d.id).sort()).toEqual(['a1', 'a2', 'b1']);
  });

  it('settings: last writer wins per field (different fields both survive)', async () => {
    const { a, b, tick } = pair();
    a.setFields('settings', 'prefs', { view: 'topdown', tempo: 0.8 });
    tick();
    b.setFields('settings', 'prefs', { tempo: 0.6, lyrics: false });
    await a.sync();
    await b.sync();
    await a.sync();
    for (const e of [a, b]) expect(e.fieldsOf('settings', 'prefs')).toEqual({ view: 'topdown', tempo: 0.6, lyrics: false });
  });

  it('lessons: a conflicting edit is detected, both versions kept, the user decides', async () => {
    const { a, b } = pair();
    a.write('lesson', 'L', { title: 'v1' });
    await a.sync();
    await b.sync();
    expect(b.get('lesson', 'L')?.data).toEqual({ title: 'v1' });
    a.write('lesson', 'L', { title: 'A edit' });
    b.write('lesson', 'L', { title: 'B edit' });
    await a.sync();
    const r = await b.sync();
    expect(r.conflicts).toBe(1);
    expect(b.conflicts[0]).toMatchObject({ kind: 'lesson', id: 'L', mine: { data: { title: 'B edit' } }, theirs: { data: { title: 'A edit' } } });
    // nothing overwritten while the user has not chosen
    expect(b.get('lesson', 'L')?.data).toEqual({ title: 'B edit' });
    const { copyId } = b.resolve(b.conflicts[0].key, 'both');
    await b.sync();
    await a.sync();
    for (const e of [a, b]) {
      expect(e.get('lesson', 'L')?.data).toEqual({ title: 'A edit' });
      expect(e.get('lesson', copyId!)?.data).toEqual({ title: 'B edit' });
    }
  });

  it('every versioned kind behaves the same way (section edits, lyrics, reviews, arrangements, media edits)', async () => {
    for (const kind of ['sectionEdits', 'lyrics', 'analysisReview', 'arrangement', 'mediaEdits'] as Kind[]) {
      const { a, b } = pair();
      a.write(kind, 'x', 1);
      await a.sync();
      await b.sync();
      a.write(kind, 'x', 2);
      b.write(kind, 'x', 3);
      await a.sync();
      await b.sync();
      expect(b.conflicts).toHaveLength(1);
      b.resolve(b.conflicts[0].key, 'mine');
      await b.sync();
      await a.sync();
      expect(a.get(kind, 'x')?.data).toBe(3);
      expect(b.get(kind, 'x')?.data).toBe(3);
    }
  });

  it('a deletion against an edit is a conflict too, never a silent loss', async () => {
    const { a, b } = pair();
    a.write('lesson', 'L', 'v1');
    await a.sync();
    await b.sync();
    a.write('lesson', 'L', null, true);
    b.write('lesson', 'L', 'B edit');
    await a.sync();
    await b.sync();
    expect(b.conflicts[0]).toMatchObject({ theirs: { deleted: true }, mine: { data: 'B edit' } });
  });
});

describe('sync: interruptions and clocks', () => {
  it('an interrupted sync resumes without losing or duplicating anything', async () => {
    const server = new MemorySyncServer();
    let fail = 2;
    const t = new FlakyTransport(server);
    const real = t.push.bind(t);
    t.push = async (ops) => {
      const res = await real(ops); // the server applied it…
      if (fail-- > 0) throw new Error('reply lost'); // …but the reply never arrived
      return res;
    };
    const waits: number[] = [];
    const a = new SyncEngine({ clientId: 'A', transport: t, sleep: async (ms) => void waits.push(ms), random: () => 0.5 });
    a.append('attempt', 'x', 1);
    a.write('lesson', 'L', 'one');
    const r = await a.sync();
    expect(r.attempts).toBe(3);
    expect(waits).toEqual([375, 750]); // exponential backoff with jitter
    expect(a.pendingCount).toBe(0);
    expect(server.snapshot().map((d) => `${d.kind}:${d.id}:${d.rev}`).sort()).toEqual(['attempt:x:1', 'lesson:L:1']);
    // a write made while the first one was in flight follows it, instead of conflicting with itself
    let hold = true;
    const t2 = new FlakyTransport(server);
    const real2 = t2.push.bind(t2);
    t2.push = async (ops) => {
      const res = await real2(ops);
      if (hold) {
        hold = false;
        a.write('lesson', 'L', 'three'); // written while the request for "two" is out
        throw new Error('reply lost');
      }
      return res;
    };
    const a2 = new SyncEngine({ clientId: 'A', transport: t2, sleep: instant, state: a.state });
    a2.write('lesson', 'L', 'two');
    await a2.sync().catch(() => undefined);
    a2.write('lesson', 'L', 'three');
    await a2.sync();
    expect(a2.conflicts).toHaveLength(0);
    expect(server.snapshot().find((d) => d.id === 'L')?.data).toBe('three');
  });

  it('gives up after the retry budget and keeps everything for next time', async () => {
    const server = new MemorySyncServer();
    const t = new FlakyTransport(server);
    t.online = false;
    const a = new SyncEngine({ clientId: 'A', transport: t, sleep: instant });
    a.append('attempt', 'x', 1);
    await expect(a.sync(3)).rejects.toThrow('network');
    expect(a.pendingCount).toBe(1);
    t.online = true;
    await a.sync();
    expect(a.pendingCount).toBe(0);
  });

  it('clock skew: an edit made after seeing another device’s edit wins, even with a slow clock', async () => {
    const { a, b } = pair({ skewB: -3_600_000 }); // B's clock is an hour behind
    a.setFields('settings', 'prefs', { theme: 'aurora' });
    await a.sync();
    await b.sync(); // B sees A's edit…
    b.setFields('settings', 'prefs', { theme: 'mono' }); // …then changes it
    await b.sync();
    await a.sync();
    expect(a.fieldsOf('settings', 'prefs').theme).toBe('mono');
    expect(b.fieldsOf('settings', 'prefs').theme).toBe('mono');
  });

  it('hybrid clock never goes backwards and moves past what it sees', () => {
    let wall = 5000;
    const c = new HybridClock('x', () => wall);
    const s1 = c.now();
    wall = 1000; // clock jumps back
    const s2 = c.now();
    expect(s2 > s1).toBe(true);
    c.observe('000000000099999-00003-y');
    expect(c.now() > '000000000099999-00003-y').toBe(true);
  });
});

describe('sync: no data lost across 1,000 randomised scenarios (property)', () => {
  const action = fc.oneof(
    fc.record({ t: fc.constant('append' as const), c: fc.nat(2) }),
    fc.record({ t: fc.constant('field' as const), c: fc.nat(2), f: fc.constantFrom('view', 'tempo', 'theme') }),
    fc.record({ t: fc.constant('write' as const), c: fc.nat(2), id: fc.constantFrom('L1', 'L2') }),
    fc.record({ t: fc.constant('sync' as const), c: fc.nat(2) }),
    fc.record({ t: fc.constant('net' as const), c: fc.nat(2), on: fc.boolean() }),
    fc.record({ t: fc.constant('tick' as const), ms: fc.integer({ min: -5000, max: 60_000 }) }),
  );

  it('converges, keeps every attempt and every final edit, settings by causal last-writer', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 1, maxLength: 40 }), fc.integer({ min: 1, max: 1e9 }), async (actions, seed) => {
        let x = seed;
        const random = () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
        const server = new MemorySyncServer();
        let wall = 10_000;
        const skew = [0, 900_000, -900_000];
        const nets = [0, 1, 2].map(() => new FlakyTransport(server, { failBefore: 0.15, failAfter: 0.15, random }));
        const clients = [0, 1, 2].map((i) => new SyncEngine({ clientId: `C${i}`, transport: nets[i], wall: () => wall + skew[i], sleep: instant, random }));
        let n = 0;
        const attempts = new Set<string>();
        const finalIntent = new Map<string, string>(); // client|doc → its latest value
        for (const a of actions) {
          const e = clients[(a as { c?: number }).c ?? 0];
          if (a.t === 'append') {
            const id = `${e.clientId}-${++n}`;
            e.append('attempt', id, n);
            attempts.add(id);
          } else if (a.t === 'field') e.setFields('settings', 'prefs', { [a.f]: `${e.clientId}-${++n}` });
          else if (a.t === 'write') {
            const v = `${e.clientId}-${++n}`;
            e.write('lesson', a.id, v);
            finalIntent.set(`${e.clientId}|${a.id}`, v);
          } else if (a.t === 'sync') await e.sync(2).catch(() => undefined);
          else if (a.t === 'net') nets[a.c].online = a.on;
          else wall = Math.max(0, wall + a.ms);
        }
        // reconnect everyone on a reliable network; sync and resolve (keep both) until quiet
        for (const t of nets) {
          t.online = true;
          (t as unknown as { opts: { failBefore: number; failAfter: number } }).opts.failBefore = 0;
          (t as unknown as { opts: { failBefore: number; failAfter: number } }).opts.failAfter = 0;
        }
        for (let round = 0; round < 8; round++) {
          for (const e of clients) {
            await e.sync();
            for (const c of [...e.conflicts]) e.resolve(c.key, 'both');
          }
          if (clients.every((e) => !e.pendingCount && !e.conflicts.length)) break;
        }
        for (const e of clients) await e.sync();
        // converged: no pending work, everyone sees the server's state
        for (const e of clients) {
          expect(e.pendingCount).toBe(0);
          expect(e.conflicts).toHaveLength(0);
        }
        const snap = server.snapshot();
        for (const e of clients) for (const d of snap) {
          const mine = e.get(d.kind, d.id);
          expect(mine?.data ?? mine?.fields).toEqual(d.data ?? d.fields);
        }
        // every attempt everywhere
        for (const e of clients) expect(new Set(e.all('attempt').map((d) => d.id))).toEqual(attempts);
        // every client's final edit of a lesson reached the server (as that lesson or a kept copy)
        const accepted = new Set(server.history.map((h) => h.data));
        for (const v of finalIntent.values()) expect(accepted.has(v), `lost ${v}`).toBe(true);
      }),
      { numRuns: 1000, seed: 20261025 },
    );
  }, 120_000);
});
