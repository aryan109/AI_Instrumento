/**
 * Songs built into the app. For the Android build (apps/desktop/scripts/android-songs.mjs) every
 * finished song's video and timeline is copied next to the pages under /songs/, with a list in
 * /songs/index.json; the app serves them from inside itself, with no network and no download.
 * New songs mean a new version of the app.
 *
 * The app serves each file whole (no partial requests), so a video is read into memory once and
 * played from there, which keeps seeking instant. The last song opened stays in memory.
 */
import type { Timeline } from '@keysutra/timeline-schema';

export interface BundledSong {
  id: string;
  title: string;
  duration: number;
  bytes: number;
}

export interface Bundle {
  version: string;
  builtAt: string;
  preset: string;
  songs: BundledSong[];
}

export const bundledFile = (id: string, f: string) => `/songs/${id}/${f}`;

/** the built-in song list, or null when this build has none */
export async function loadBundle(): Promise<Bundle | null> {
  try {
    const r = await fetch('/songs/index.json', { cache: 'no-store' });
    if (!r.ok) return null;
    const j = (await r.json()) as Bundle;
    return Array.isArray(j?.songs) && j.songs.length ? j : null;
  } catch {
    return null;
  }
}

let last: { id: string; url: string; timeline: Timeline } | null = null;

/** a built-in song's timeline and a playable address for its video */
export async function openBundled(id: string): Promise<{ url: string; timeline: Timeline }> {
  if (last?.id === id) return last;
  const [tr, vr] = await Promise.all([fetch(bundledFile(id, 'timeline.json')), fetch(bundledFile(id, 'video.mp4'))]);
  if (!tr.ok || !vr.ok) throw new Error(`this song is missing from the app (${tr.ok ? vr.status : tr.status})`);
  const timeline = (await tr.json()) as Timeline;
  const video = new Blob([await vr.arrayBuffer()], { type: 'video/mp4' });
  if (last) URL.revokeObjectURL(last.url);
  last = { id, url: URL.createObjectURL(video), timeline };
  return last;
}
