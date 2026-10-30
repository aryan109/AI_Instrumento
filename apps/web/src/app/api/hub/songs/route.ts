import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { HUB_DIR, songFileName } from '../hub';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 2 * 1024 * 1024;

/** every song the hub knows and whether its video is ready (hub/index.json, written by npm run hub) */
export function GET() {
  const index = path.join(HUB_DIR, 'index.json');
  if (!existsSync(index)) return Response.json({ hub: false, songs: [] });
  try {
    return Response.json({ hub: true, ...JSON.parse(readFileSync(index, 'utf8')) }, { headers: { 'cache-control': 'no-store' } });
  } catch {
    // the hub rewrites the file atomically; a failed read is only a moment
    return Response.json({ hub: true, songs: [] }, { headers: { 'cache-control': 'no-store' } });
  }
}

/** add a song: the hub renders it within a few seconds */
export async function POST(req: Request) {
  if (!existsSync(path.join(HUB_DIR, 'index.json'))) return Response.json({ error: 'The hub is not running on this computer (npm run hub).' }, { status: 503 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') return Response.json({ error: 'Choose a MIDI file.' }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: 'That file is larger than 2 MB.' }, { status: 413 });
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 4).toString('latin1') !== 'MThd') return Response.json({ error: 'That is not a MIDI file.' }, { status: 400 });
  const name = songFileName(file.name);
  if (!name) return Response.json({ error: 'Give the file a name.' }, { status: 400 });
  const dir = path.join(HUB_DIR, 'songs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, name), bytes);
  return Response.json({ ok: true, name }, { status: 201 });
}
