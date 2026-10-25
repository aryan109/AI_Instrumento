/**
 * Guitar and drum views on the web (plan: instrument views): build the timeline for an instrument
 * from the song's MIDI bytes, and the notes the engine's views draw (string / fret, kit piece).
 */
import { fingerGuitar, instrumentParts, instrumentTimeline, laneOf, LANE_NOTE, availableViews, type InstrumentPart, type ViewInstrument } from '@keysutra/music-core';
import type { DrumViewNote, GuitarViewNote } from '@keysutra/engine';
import type { Timeline } from '@keysutra/timeline-schema';
import type { LibraryStore } from '@keysutra/storage';
import { songBytes } from '../learn/songs';

export type { ViewInstrument };
export const INSTRUMENT_LABELS: Record<ViewInstrument, string> = { piano: 'Piano', guitar: 'Guitar', drums: 'Drums' };

const cache = new Map<string, { parts: InstrumentPart[]; timelines: Partial<Record<'guitar' | 'drums', Timeline>> }>();

async function bytesOf(songId: string, library: LibraryStore): Promise<Uint8Array | null> {
  if (songId.startsWith('example:')) {
    const r = await fetch(`/api/analyzer/examples/${encodeURIComponent(songId.slice('example:'.length))}/file.mid`).catch(() => null);
    if (r?.ok) return new Uint8Array(await r.arrayBuffer());
  }
  return songBytes(songId, library);
}

/** the instruments of a song's file, or null when its MIDI file is not available */
export async function songInstruments(songId: string, library: LibraryStore): Promise<{ parts: InstrumentPart[]; views: ViewInstrument[]; bytes: Uint8Array } | null> {
  const bytes = await bytesOf(songId, library);
  if (!bytes) return null;
  const c = cache.get(songId) ?? { parts: instrumentParts(bytes), timelines: {} };
  cache.set(songId, c);
  return { parts: c.parts, views: availableViews(c.parts), bytes };
}

export async function viewTimeline(songId: string, library: LibraryStore, instrument: 'guitar' | 'drums', fileName = 'song.mid'): Promise<Timeline> {
  const info = await songInstruments(songId, library);
  if (!info) throw new Error('The MIDI file of this song is not on this device.');
  const c = cache.get(songId)!;
  c.timelines[instrument] ??= instrumentTimeline(info.bytes, fileName, instrument);
  return c.timelines[instrument]!;
}

export function guitarNotes(tl: Timeline): GuitarViewNote[] {
  const pos = fingerGuitar(tl.notes);
  return tl.notes
    .map((n) => ({ id: n.id, start: n.start, end: n.end, pitch: n.pitch, velocity: n.velocity, string: pos.get(n.id)?.string ?? 5, fret: pos.get(n.id)?.fret ?? 0 }))
    .sort((a, b) => a.start - b.start);
}

export function drumNotes(tl: Timeline): DrumViewNote[] {
  return tl.notes.flatMap((n) => {
    const lane = laneOf(n.pitch);
    return lane ? [{ id: n.id, start: n.start, pitch: n.pitch, velocity: n.velocity, lane }] : [];
  });
}

/** what an e-kit sends → the note the drum timeline uses (any snare note counts as the snare) */
export function normaliseDrumPitch(p: number): number {
  const lane = laneOf(p);
  return lane ? LANE_NOTE[lane] : p;
}
