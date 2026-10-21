/**
 * Where songs come from: the analyzer's examples, or MIDI files the learner imported, which are
 * kept on this device (original bytes + timeline built on the device, deduplicated by content hash)
 * so they survive a reload and open again from the library. No service is needed to import.
 */
import { assertTimeline, type Timeline } from '@keysutra/timeline-schema';
import { contentHash, type LibraryStore } from '@keysutra/storage';
import { buildPerformanceTimeline } from '@keysutra/music-core';

export type Song = { id: string; title: string; timeline: Timeline };

export async function listExamples(): Promise<string[]> {
  const r = await fetch('/api/analyzer/examples');
  if (!r.ok) throw new Error('Analyzer is not running (port 8000). Start it with npm run dev.');
  return ((await r.json()) as { name: string }[]).map((e) => e.name);
}

export async function loadExample(name: string): Promise<Song> {
  const r = await fetch(`/api/analyzer/examples/${encodeURIComponent(name)}/timeline?selection=lead`);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? r.statusText);
  const tl = assertTimeline(await r.json());
  return { id: `example:${name}`, title: tl.meta.title, timeline: tl };
}

/** analyse (once) and keep an imported MIDI file */
export async function importMidi(file: File, library: LibraryStore): Promise<Song> {
  const bytes = await file.arrayBuffer();
  const hash = await contentHash(bytes);
  const existing = await library.findByHash<Timeline>(hash);
  if (existing) return { id: existing.id, title: existing.title, timeline: assertTimeline(existing.timeline) };
  // build the lesson on this device (same result as the analyzer, parity-tested); the analyzer
  // is only a fallback if the on-device builder cannot read the file
  let tl: Timeline;
  let builder: 'device' | 'analyzer' = 'device';
  try {
    tl = assertTimeline(buildPerformanceTimeline(new Uint8Array(bytes), file.name, 'lead'));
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
  await library.saveSong({ id, title: tl.meta.title, sourceName: file.name, hash, size: bytes.byteLength, addedAt: Date.now(), timeline: tl, bytes, builder });
  return { id, title: tl.meta.title, timeline: tl };
}

export async function loadSong(id: string, library: LibraryStore): Promise<Song> {
  if (id.startsWith('example:')) return loadExample(id.slice('example:'.length));
  const saved = await library.getSong<Timeline>(id);
  if (!saved) throw new Error('That song is no longer on this device. Import it again.');
  return { id: saved.id, title: saved.title, timeline: assertTimeline(saved.timeline) };
}
