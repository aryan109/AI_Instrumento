import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { HUB_DIR, RENDER_FILES, parseRange } from '../../../hub';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** a rendered song's files; the video supports byte ranges, so players can seek and start fast */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await ctx.params;
  const type = RENDER_FILES[file];
  if (!/^[0-9a-f]{16}$/.test(id) || !type) return new Response('not found', { status: 404 });
  const full = path.join(HUB_DIR, 'renders', id, file);
  // a render is only served once its manifest exists (it is written last)
  if (!existsSync(full) || !existsSync(path.join(HUB_DIR, 'renders', id, 'manifest.json'))) return new Response('not found', { status: 404 });
  const size = statSync(full).size;
  // a song's id is the hash of its bytes, so a render never changes: cache it for a day, on the device
  // only (private), since the hub may be behind an access code
  const headers: Record<string, string> = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=86400' };
  const range = parseRange(req.headers.get('range'), size);
  if (range === 'invalid') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const body = Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream;
  headers['content-length'] = String(end - start + 1);
  if (range) headers['content-range'] = `bytes ${start}-${end}/${size}`;
  return new Response(body, { status: range ? 206 : 200, headers });
}
