import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { contractJson, PushRequestSchema, PullResponseSchema } from './schemas';
import { SyncEngine } from './engine';
import { MemorySyncServer } from './memory-server';

const DIR = path.resolve(__dirname, '../contract');

describe('API contract (X3)', () => {
  it('contract/*.schema.json are generated from the zod schemas and up to date', () => {
    const json = contractJson();
    for (const [name, schema] of Object.entries(json)) {
      const file = path.join(DIR, `${name}.schema.json`);
      const text = JSON.stringify(schema, null, 1) + '\n';
      if (process.env.UPDATE_CONTRACT || !existsSync(file)) writeFileSync(file, text);
      expect(readFileSync(file, 'utf8'), `${name} is stale: run UPDATE_CONTRACT=1 npx vitest run packages/sync`).toBe(text);
    }
  });

  it('what the engine sends and the reference server answers fits the contract', async () => {
    const server = new MemorySyncServer();
    const sent: unknown[] = [];
    const e = new SyncEngine({
      clientId: 'A',
      transport: {
        push: async (ops) => (sent.push({ ops }), server.apply(ops)),
        pull: async (c, l) => server.pull(c, l),
      },
    });
    e.append('attempt', 'a', { x: 1 });
    e.setFields('settings', 'prefs', { view: 'topdown' });
    e.write('lesson', 'L', { t: 1 });
    await e.sync();
    for (const body of sent) expect(PushRequestSchema.safeParse(body).success).toBe(true);
    expect(PullResponseSchema.safeParse(server.pull(0, 50)).success).toBe(true);
  });
});
