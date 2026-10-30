import path from 'node:path';

/** where `npm run hub` keeps uploaded songs and rendered videos */
export const HUB_DIR = process.env.KEYSUTRA_HUB_DIR ?? path.resolve(process.cwd(), '..', '..', 'hub');

export const RENDER_FILES: Record<string, string> = {
  'manifest.json': 'application/json',
  'timeline.json': 'application/json',
  'song.mid': 'audio/midi',
  'video.mp4': 'video/mp4',
};

/** a safe file name for an uploaded song ("Laxmi Mata Aarti.mid"), or null */
export function songFileName(name: string): string | null {
  const base = path.basename(name).replace(/[^\w .()-]+/g, '_').replace(/^[ .]+/, '').slice(0, 120);
  if (!base) return null;
  return /\.midi?$/i.test(base) ? base : `${base}.mid`;
}

/** a byte range from a Range header ("bytes=100-", "bytes=-500"), or null for the whole file */
export function parseRange(header: string | null, size: number): { start: number; end: number } | 'invalid' | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return 'invalid';
  let start: number;
  let end: number;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  if (start >= size || start > end) return 'invalid';
  return { start, end };
}
