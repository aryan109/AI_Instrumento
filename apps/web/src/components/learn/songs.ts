/**
 * Where songs come from: the analyzer's examples, or MIDI files the learner imported, which are
 * kept on this device (original bytes + timeline built on the device, deduplicated by content hash)
 * so they survive a reload and open again from the library. No service is needed to import.
 */
import { assertTimeline, type LessonSource, type Timeline } from '@keysutra/timeline-schema';
import { contentHash, type LibraryStore, type SavedSong } from '@keysutra/storage';
import { buildPerformanceTimeline } from '@keysutra/music-core';

/** `timelineAll` (every non-drum part) is what hand selection is built from */
export type Song = { id: string; title: string; timeline: Timeline; timelineAll?: Timeline };

/** the example songs ship with the app (public/examples); the analyzer's list is the fallback */
export async function listExamples(): Promise<string[]> {
  const local = await fetch('/examples/index.json').catch(() => null);
  if (local?.ok) return ((await local.json()) as { name: string }[]).map((e) => e.name);
  const r = await fetch('/api/analyzer/examples');
  if (!r.ok) throw new Error('Analyzer is not running (port 8000). Start it with npm run dev.');
  return ((await r.json()) as { name: string }[]).map((e) => e.name);
}

/** an example's original MIDI file, from the app (or the analyzer) */
export async function exampleBytes(name: string): Promise<Uint8Array | null> {
  for (const url of [`/examples/${encodeURIComponent(name)}`, `/api/analyzer/examples/${encodeURIComponent(name)}/file.mid`]) {
    const r = await fetch(url).catch(() => null);
    if (r?.ok) return new Uint8Array(await r.arrayBuffer());
  }
  return null;
}

/** an example's timeline, built on this device (the same builder as the analyzer's, parity-tested) */
export async function exampleTimeline(name: string, selection: 'lead' | 'all'): Promise<Timeline> {
  const bytes = await exampleBytes(name);
  if (bytes) return assertTimeline(buildPerformanceTimeline(bytes, name, selection));
  const r = await fetch(`/api/analyzer/examples/${encodeURIComponent(name)}/timeline?selection=${selection}`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? r.statusText);
  return assertTimeline(await r.json());
}

export async function loadExample(name: string): Promise<Song> {
  const bytes = await exampleBytes(name);
  if (bytes) {
    const tl = assertTimeline(buildPerformanceTimeline(bytes, name, 'lead'));
    return { id: `example:${name}`, title: tl.meta.title, timeline: tl, timelineAll: allTimeline(bytes.buffer as ArrayBuffer, name) };
  }
  const url = (sel: string) => `/api/analyzer/examples/${encodeURIComponent(name)}/timeline?selection=${sel}`;
  const [r, rAll] = await Promise.all([fetch(url('lead')), fetch(url('all')).catch(() => null)]);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? r.statusText);
  const tl = assertTimeline(await r.json());
  const all = rAll?.ok ? assertTimeline(await rAll.json()) : undefined;
  return { id: `example:${name}`, title: tl.meta.title, timeline: tl, timelineAll: all };
}

/** analyse (once) and keep an imported MIDI file */
export async function importMidi(file: File, library: LibraryStore, provenance: 'import' | 'userPerformance' = 'import'): Promise<Song> {
  const bytes = await file.arrayBuffer();
  const hash = await contentHash(bytes);
  const existing = await library.findByHash<Timeline>(hash);
  if (existing) return toSong(existing);
  // build the lesson on this device (same result as the analyzer, parity-tested); the analyzer
  // is only a fallback if the on-device builder cannot read the file
  let tl: Timeline;
  let all: Timeline | undefined;
  let builder: 'device' | 'analyzer' = 'device';
  try {
    tl = assertTimeline(buildPerformanceTimeline(new Uint8Array(bytes), file.name, 'lead'));
    all = allTimeline(bytes, file.name);
  } catch (deviceError) {
    builder = 'analyzer';
    const body = new FormData();
    body.append('file', new Blob([bytes]), file.name);
    const r = await fetch('/api/analyzer/scores?selection=lead', { method: 'POST', body }).catch(() => null);
    const json = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) throw new Error(json.detail ?? `Could not read this MIDI file (${(deviceError as Error).message})`);
    tl = assertTimeline(json.timeline);
  }
  const id = `upload:${hash.slice(0, 24)}`;
  await library.saveSong({ id, title: tl.meta.title, sourceName: file.name, hash, size: bytes.byteLength, addedAt: Date.now(), timeline: tl, timelineAll: all, bytes, builder, provenance });
  return { id, title: tl.meta.title, timeline: tl, timelineAll: all };
}

export async function loadSong(id: string, library: LibraryStore): Promise<Song> {
  if (id.startsWith('example:')) return loadExample(id.slice('example:'.length));
  const saved = await library.getSong<Timeline>(id);
  if (!saved) throw new Error('That song is no longer on this device. Import it again.');
  return toSong(saved);
}

/** the every-part timeline, or undefined if the file has only drums besides the lead */
function allTimeline(bytes: ArrayBuffer, name: string): Timeline | undefined {
  try {
    return assertTimeline(buildPerformanceTimeline(new Uint8Array(bytes), name, 'all'));
  } catch {
    return undefined;
  }
}

/** songs imported before hand selection existed get their full timeline rebuilt from the bytes */
function toSong(saved: SavedSong<Timeline>): Song {
  const timeline = assertTimeline(saved.timeline);
  const timelineAll = saved.timelineAll ? assertTimeline(saved.timelineAll) : saved.bytes ? allTimeline(saved.bytes, saved.sourceName) : undefined;
  return { id: saved.id, title: saved.title, timeline, timelineAll };
}

/** the original MIDI bytes of a song kept on this device, for the video exporter */
export async function songBytes(id: string, library: LibraryStore): Promise<Uint8Array | null> {
  const saved = await library.getSong(id);
  return saved?.bytes ? new Uint8Array(saved.bytes) : null;
}

// ------------------------------------------------------------------ lessons (C6.1)

const fromBase64 = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * The song a lesson is built on: a bundled example (needs the analyzer), or the MIDI file the
 * lesson carries, imported into this device's library (deduplicated by content hash).
 */
export async function lessonSong(source: LessonSource, library: LibraryStore): Promise<Song> {
  if (source.kind === 'example') return loadExample(source.name);
  const bytes = fromBase64(source.base64);
  return importMidi(new File([bytes], source.fileName, { type: 'audio/midi' }), library);
}

/** the timeline a lesson's note ids refer to */
export function lessonTimeline(song: Song, selection: 'lead' | 'all'): Timeline {
  return selection === 'all' && song.timelineAll ? song.timelineAll : song.timeline;
}
