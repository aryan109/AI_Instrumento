import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROOT = path.resolve(process.cwd(), '..', '..');
const EXAMPLES = path.join(ROOT, 'examples');
const UPLOADS = path.join(ROOT, 'services', 'analyzer', '.data', 'uploads');
const OUT = path.join(ROOT, 'out');
const EXPORTER = path.join(ROOT, 'services', 'exporter', 'src', 'export.mjs');

const THEMES = ['aurora', 'royal-gold', 'tiranga', 'synthwave', 'mono'];
const LABELS = ['none', 'western', 'sargam'];
const ASPECTS = ['16:9', '9:16', '1:1'];
const VIEWS = ['classic', 'runway', 'topdown', 'cinematic'];
const RES = ['720p', '1080p', '4k'];

interface Body {
  source: { kind: 'example'; name: string } | { kind: 'upload'; id: string; title: string };
  selection: 'lead' | 'all';
  theme: string;
  labels: string;
  keyLabels: string;
  view: string;
  aspect: string;
  res: string;
  fps: number;
}

function resolveSource(src: Body['source']): { file: string; title?: string } | null {
  if (src.kind === 'example') {
    // only names that are actually in the examples directory
    const names = existsSync(EXAMPLES) ? readdirSync(EXAMPLES) : [];
    return names.includes(src.name) ? { file: path.join(EXAMPLES, src.name) } : null;
  }
  if (!/^[0-9a-f]{16}$/.test(src.id)) return null;
  const file = path.join(UPLOADS, `${src.id}.mid`);
  return existsSync(file) ? { file, title: src.title } : null;
}

export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  const source = resolveSource(body.source);
  if (
    !source ||
    !THEMES.includes(body.theme) ||
    !LABELS.includes(body.labels) ||
    !LABELS.includes(body.keyLabels) ||
    !VIEWS.includes(body.view) ||
    !ASPECTS.includes(body.aspect) ||
    !RES.includes(body.res) ||
    ![24, 30, 60].includes(body.fps) ||
    !['lead', 'all'].includes(body.selection)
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
