/**
 * The real renderer for the hub's queue: the analyzer builds the timeline, the exporter renders it
 * (GPU, headless Chrome) with the piano audio. Both are the same tools `npm run export` uses.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function run(cmd, args, { cwd, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, shell: process.platform === 'win32' && cmd === 'uv', windowsHide: true });
    let tail = '';
    const take = (buf) => {
      const text = buf.toString();
      tail = (tail + text).slice(-4000);
      if (onLine) for (const line of text.split(/\r?\n/)) if (line) onLine(line);
    };
    p.stdout.on('data', take);
    p.stderr.on('data', take);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} exited ${code}: ${tail.trim().split(/\r?\n/).slice(-3).join(' | ')}`))));
  });
}

/** the exporter's stages, as shares of the whole render */
const STAGES = { analyse: [0, 0.02], bundle: [0.02, 0.05], video: [0.05, 0.85], audio: [0.85, 0.95], mux: [0.95, 1] };

export function makeRenderer({ root, preset }) {
  return async function render(song, dir, onProgress) {
    const timeline = path.join(dir, 'timeline.json');
    onProgress('analyse', 0);
    await run('uv', ['run', '--project', path.join(root, 'services', 'analyzer'), 'analyzer-cli', song.file, '-o', timeline, '--selection', 'lead'], { cwd: root });
    const args = [
      path.join(root, 'services', 'exporter', 'src', 'export.mjs'),
      '--timeline', timeline,
      '--title', song.title,
      '--res', preset.res,
      '--fps', String(preset.fps),
      '--aspect', preset.aspect,
      '--view', preset.view,
      '--theme', preset.theme,
      // the finger to use on every falling note (feedback item 1)
      '--labels', preset.labels ?? 'finger',
      // zoom to the song's keys, so the notes (and their finger numbers) are wide enough to read
      '--framing', preset.framing ?? 'song',
      '--out', path.join(dir, 'video.mp4'),
      '--json-progress',
    ];
    await run(process.execPath, args, {
      cwd: root,
      onLine: (line) => {
        if (!line.startsWith('PROGRESS ')) return;
        try {
          const p = JSON.parse(line.slice(9));
          const [a, b] = STAGES[p.stage] ?? [null, null];
          if (a === null) return;
          const within = p.frame !== undefined && p.frames ? p.frame / p.frames : 0;
          onProgress(p.stage, a + (b - a) * within);
        } catch {
          // a partial line: the next one carries the progress
        }
      },
    });
    const tl = JSON.parse(readFileSync(timeline, 'utf8'));
    return { duration: Math.round((tl.meta.trimEnd - tl.meta.trimStart) * 1000) / 1000 };
  };
}
