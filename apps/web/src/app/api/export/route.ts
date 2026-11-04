import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROOT = path.resolve(process.cwd(), '..', '..');
const EXAMPLES = path.join(ROOT, 'examples');
const UPLOADS = path.join(ROOT, 'services', 'analyzer', '.data', 'uploads');
const OUT = path.join(ROOT, 'out');
const EXPORTER = path.join(ROOT, 'services', 'exporter', 'src', 'export.mjs');

const THEMES = ['aurora', 'royal-gold', 'tiranga', 'synthwave', 'mono', 'monsoon', 'festival'];
const PACKS = ['cosmic-piano', 'golden-stage', 'minimal-studio', 'monsoon', 'festival'];
const LABELS = ['none', 'western', 'sargam'];
/** the falling notes may also show the finger that plays each note */
const NOTE_LABELS = [...LABELS, 'finger'];
const ASPECTS = ['16:9', '9:16', '1:1'];
const VIEWS = ['classic', 'runway', 'topdown', 'cinematic'];
const RES = ['720p', '1080p', '4k'];

interface Body {
  source:
    | { kind: 'example'; name: string }
    | { kind: 'upload'; id: string; title: string }
    /** a song kept in the browser (an import or a recorded performance): the MIDI file itself */
    | { kind: 'bytes'; title: string; base64: string };
  /** learning (incoming notes) or performance (light from the keys) */
  mode?: 'learning' | 'performance';
  /** visual pack id (P4.6) */
  pack?: string;
  selection: 'lead' | 'all';
  theme: string;
  labels: string;
  keyLabels: string;
  view: string;
  aspect: string;
  res: string;
  fps: number;
  /** Performance Mode drop points, song seconds (P4.3 / P5.3) */
  drops?: number[];
  framing?: 'full' | 'song' | 'follow';
  /** a guitar or drum video of that part (C6.6) */
  instrument?: 'piano' | 'guitar' | 'drums';
  /** karaoke lyric track (music-core LyricTrack, ticks) */
  lyrics?: { version: 1; lines: { tick: number; text: string; words?: { tick: number; text: string }[] }[] };
}

function resolveSource(src: Body['source']): { file: string; title?: string } | null {
  if (src.kind === 'example') {
    // only names that are actually in the examples directory
    const names = existsSync(EXAMPLES) ? readdirSync(EXAMPLES) : [];
    return names.includes(src.name) ? { file: path.join(EXAMPLES, src.name) } : null;
  }
  if (src.kind === 'bytes') {
    const bytes = Buffer.from(src.base64, 'base64');
    // a real Standard MIDI File, at most 5 MB; stored by content hash, never by a client-chosen name
    if (bytes.length < 14 || bytes.length > 5 * 1024 * 1024 || bytes.subarray(0, 4).toString('latin1') !== 'MThd') return null;
    const dir = path.join(OUT, '.sources');
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${createHash('sha256').update(bytes).digest('hex').slice(0, 24)}.mid`);
    if (!existsSync(file)) writeFileSync(file, bytes);
    return { file, title: src.title };
  }
  if (!/^[0-9a-f]{16}$/.test(src.id)) return null;
  const file = path.join(UPLOADS, `${src.id}.mid`);
  return existsSync(file) ? { file, title: src.title } : null;
}

const isTick = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 1e9;
const isText = (x: unknown) => typeof x === 'string' && x.length <= 300;
function validLyrics(l: Body['lyrics']): boolean {
  if (!l || l.version !== 1 || !Array.isArray(l.lines) || l.lines.length > 2000) return false;
  return l.lines.every(
    (x) => x && isTick(x.tick) && isText(x.text) && (x.words === undefined || (Array.isArray(x.words) && x.words.length <= 100 && x.words.every((w) => w && isTick(w.tick) && isText(w.text)))),
  );
}
/** the exporter reads the lyric track from a file (keeps the command line short) */
function writeLyrics(l: NonNullable<Body['lyrics']>): string {
  const dir = path.join(ROOT, '.cache', 'export');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `lyrics-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.json`);
  writeFileSync(file, JSON.stringify({ version: 1, lines: l.lines.map((x) => ({ tick: x.tick, text: x.text, ...(x.words ? { words: x.words.map((w) => ({ tick: w.tick, text: w.text })) } : {}) })) }));
  return file;
}

export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  const source = resolveSource(body.source);
  if (
    !source ||
    !THEMES.includes(body.theme) ||
    !NOTE_LABELS.includes(body.labels) ||
    !LABELS.includes(body.keyLabels) ||
    !VIEWS.includes(body.view) ||
    !ASPECTS.includes(body.aspect) ||
    !RES.includes(body.res) ||
    ![24, 30, 60].includes(body.fps) ||
    !['lead', 'all'].includes(body.selection) ||
    (body.mode !== undefined && !['learning', 'performance'].includes(body.mode)) ||
    (body.pack !== undefined && !PACKS.includes(body.pack)) ||
    (body.lyrics !== undefined && !validLyrics(body.lyrics)) ||
    (body.framing !== undefined && !['full', 'song', 'follow'].includes(body.framing)) ||
    (body.instrument !== undefined && !['piano', 'guitar', 'drums'].includes(body.instrument)) ||
    (body.drops !== undefined && (!Array.isArray(body.drops) || body.drops.length > 64 || !body.drops.every((d) => typeof d === 'number' && Number.isFinite(d) && d >= 0 && d < 36000)))
  ) {
    return new Response('invalid export request', { status: 400 });
  }

  const args = [
    EXPORTER,
    '--file', source.file,
    '--selection', body.selection,
    '--theme', body.theme,
    '--labels', body.labels,
    '--key-labels', body.keyLabels,
    '--view', body.view,
    '--aspect', body.aspect,
    '--res', body.res,
    '--fps', String(body.fps),
    '--mode', body.mode ?? 'learning',
    ...(body.pack ? ['--pack', body.pack] : []),
    ...(body.lyrics ? ['--lyrics', writeLyrics(body.lyrics)] : []),
    '--framing', body.framing ?? 'full',
    ...(body.instrument && body.instrument !== 'piano' ? ['--instrument', body.instrument] : []),
    ...(body.drops?.length ? ['--drops', body.drops.map((d) => d.toFixed(4)).join(',')] : []),
    '--json-progress',
  ];
  if (source.title) args.push('--title', source.title.slice(0, 80));

  const child = spawn(process.execPath, args, { cwd: ROOT });
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
      let pending = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        pending += chunk.toString();
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('PROGRESS ')) send(JSON.parse(line.slice(9)));
        }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-2000);
      });
      child.on('close', (code) => {
        if (code !== 0) send({ stage: 'error', message: stderr.trim().split('\n').pop() || `exporter exited ${code}` });
        controller.close();
      });
    },
    cancel() {
      child.kill();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
}

export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('file') ?? '';
  if (!/^[\w\- .]+\.mp4$/.test(name)) return new Response('bad name', { status: 400 });
  const file = path.join(OUT, name);
  if (!existsSync(file)) return new Response('not found', { status: 404 });
  return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
    headers: {
      'content-type': 'video/mp4',
      'content-length': String(statSync(file).size),
      'content-disposition': `attachment; filename="${name}"`,
    },
  });
}
