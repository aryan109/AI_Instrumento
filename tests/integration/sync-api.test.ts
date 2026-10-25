import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HttpTransport, SyncEngine, devLogin } from '@keysutra/sync';

/**
 * X3 + X4 together: two sync engines talking to the real services/api (spawned on a free port,
 * a throw-away database) behave like they do against the reference server.
 */
const ROOT = path.resolve(__dirname, '../..');
const PORT = 8100 + Math.floor(Math.random() * 800);
const BASE = `http://127.0.0.1:${PORT}`;
const hasUv = spawnSync('uv', ['--version']).status === 0;
let proc: ChildProcess | null = null;
let dir = '';

describe.skipIf(!hasUv)('sync engine ↔ services/api (integration)', () => {
  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'keysutra-api-'));
    proc = spawn('uv', ['run', '--project', 'services/api', 'uvicorn', 'api.main:app', '--port', String(PORT)], {
      cwd: ROOT,
      env: { ...process.env, KEYSUTRA_DEV_AUTH: '1', KEYSUTRA_API_DB: path.join(dir, 'db.sqlite'), KEYSUTRA_API_OBJECTS: path.join(dir, 'objects'), KEYSUTRA_API_SECRET: 'integration' },
      stdio: 'ignore',
    });
    for (let i = 0; i < 120; i++) {
      const ok = await fetch(`${BASE}/health`).then((r) => r.ok, () => false);
      if (ok) return;
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('the API did not start');
  }, 60_000);

  afterAll(() => {
    proc?.kill();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* the database may still be closing */
    }
  });

  it('two devices: attempts union, settings per field, a lesson conflict kept as both', async () => {
    const { token } = await devLogin(BASE, 'learner@example.com');
    const a = new SyncEngine({ clientId: 'laptop', transport: new HttpTransport(BASE, () => token) });
    const b = new SyncEngine({ clientId: 'tablet', transport: new HttpTransport(BASE, () => token) });
    const lesson = (title: string) => ({ kind: 'keysutra-lesson', version: 1, id: 'L1', title, author: '', createdAt: 1, updatedAt: 1, source: { kind: 'example', name: 'x.mid' }, selection: 'lead', hands: 'R', difficulty: 'beginner', steps: [{ startNoteId: 0, title: '', instructions: '' }], mastery: { minAccuracy: 0.95, minTiming: 0.9, passesToMaster: 3, criticalMissesAllowed: 0 }, schedule: { plan: 'single', joinPrevious: true }, tempo: { start: 0.6, target: 1 }, provenance: 'userEdit' });
    a.append('attempt', 'a1', { acc: 0.9 });
    b.append('attempt', 'b1', { acc: 0.8 });
    a.setFields('settings', 'prefs', { view: 'topdown' });
    b.setFields('settings', 'prefs', { lyrics: false });
    a.write('lesson', 'L1', lesson('v1'));
    await a.sync();
    await b.sync();
    a.write('lesson', 'L1', lesson('laptop edit'));
    b.write('lesson', 'L1', lesson('tablet edit'));
    await a.sync();
    await b.sync();
    expect(b.conflicts).toHaveLength(1);
    const { copyId } = b.resolve(b.conflicts[0].key, 'both');
    await b.sync();
    await a.sync();
    for (const e of [a, b]) {
      expect(e.all('attempt').map((d) => d.id).sort()).toEqual(['a1', 'b1']);
      expect(e.fieldsOf('settings', 'prefs')).toEqual({ view: 'topdown', lyrics: false });
      expect((e.get('lesson', 'L1')?.data as { title: string }).title).toBe('laptop edit');
      expect((e.get('lesson', copyId!)?.data as { title: string }).title).toBe('tablet edit');
    }
    // another account sees none of it
    const other = await devLogin(BASE, 'someone@example.com');
    const c = new SyncEngine({ clientId: 'x', transport: new HttpTransport(BASE, () => other.token) });
    await c.sync();
    expect(c.all('attempt')).toHaveLength(0);
  }, 60_000);
});
