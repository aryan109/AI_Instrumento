/**
 * Learning sections built from the Performance Timeline (v1, seconds), the data the app renders.
 *
 * Master Doc §4.3 order: phrase boundaries first; long phrases are split at their widest internal
 * gap (a rest); tiny phrases are merged with a neighbour. A section is never empty.
 */
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';

export interface LearnSection {
  index: number;
  name: string;
  /** note ids in time order */
  noteIds: number[];
  noteCount: number;
  /** first onset / last release (song seconds) */
  firstNote: number;
  lastNote: number;
  /** playback window including a lead-in and a short tail */
  start: number;
  end: number;
  startBar: number;
  endBar: number;
}

export interface SectionOptions {
  /** sections with fewer notes are merged into a neighbour */
  minNotes: number;
  /** longer phrases are split at their widest rests */
  maxNotes: number;
  /** longer phrases are split even if they have few notes */
  maxSeconds: number;
  /** lead-in before the first note, in beats */
  leadInBeats: number;
}

export const DEFAULT_SECTION_OPTIONS: SectionOptions = { minNotes: 6, maxNotes: 16, maxSeconds: 10, leadInBeats: 2 };

function splitLong(notes: TimelineNote[], opts: SectionOptions): TimelineNote[][] {
  const duration = notes.length ? notes[notes.length - 1].end - notes[0].start : 0;
  if (notes.length <= opts.maxNotes && duration <= opts.maxSeconds) return [notes];
  // widest gap that still leaves >= minNotes on each side
  let best = -1;
  let bestGap = -Infinity;
  for (let i = opts.minNotes; i <= notes.length - opts.minNotes; i++) {
    const gap = notes[i].start - notes[i - 1].start;
    // prefer gaps near the middle when widths tie (keeps sections balanced)
    const balance = 1 - Math.abs(i / notes.length - 0.5) * 0.2;
    if (gap * balance > bestGap) {
      bestGap = gap * balance;
      best = i;
    }
  }
  if (best < 0) return [notes];
  return [...splitLong(notes.slice(0, best), opts), ...splitLong(notes.slice(best), opts)];
}

export function barAt(timeline: Timeline, t: number): number {
  const beats = timeline.beats;
  if (!beats.length) return 1;
  let lo = 0;
  let hi = beats.length - 1;
  if (t < beats[0].t) return beats[0].bar;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (beats[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return beats[lo].bar;
}

export function buildSections(timeline: Timeline, options: Partial<SectionOptions> = {}): LearnSection[] {
  const opts = { ...DEFAULT_SECTION_OPTIONS, ...options };
  const notes = [...timeline.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  if (!notes.length) return [];

  // 1. group by analyzer phrase (fallback: one group)
  const byPhrase = new Map<number, TimelineNote[]>();
  for (const n of notes) {
    const key = Number.isFinite(n.phraseId) ? n.phraseId : 0;
    if (!byPhrase.has(key)) byPhrase.set(key, []);
    byPhrase.get(key)!.push(n);
  }
  let groups = [...byPhrase.values()].sort((a, b) => a[0].start - b[0].start);

  // 2. split long phrases at rests
  groups = groups.flatMap((g) => splitLong(g, opts));

  // 3. merge tiny groups into the neighbour with the smaller gap
  let merged = true;
  while (merged && groups.length > 1) {
    merged = false;
    for (let i = 0; i < groups.length; i++) {
      if (groups[i].length >= opts.minNotes) continue;
      const prevGap = i > 0 ? groups[i][0].start - groups[i - 1][groups[i - 1].length - 1].start : Infinity;
      const nextGap = i < groups.length - 1 ? groups[i + 1][0].start - groups[i][groups[i].length - 1].start : Infinity;
      const j = prevGap <= nextGap ? i - 1 : i + 1;
      const a = Math.min(i, j);
      groups.splice(a, 2, [...groups[a], ...groups[a + 1]]);
      merged = true;
      break;
    }
  }

  const beatSec = 60 / (timeline.meta.bpm || 120);
  return groups.map((g, index) => {
    const firstNote = g[0].start;
    const lastNote = Math.max(...g.map((n) => n.end));
    const start = Math.max(timeline.meta.trimStart, firstNote - opts.leadInBeats * beatSec);
    return {
      index,
      name: `Section ${index + 1}`,
      noteIds: g.map((n) => n.id),
      noteCount: g.length,
      firstNote,
      lastNote,
      start,
      end: lastNote + 0.6,
      startBar: barAt(timeline, firstNote),
      endBar: barAt(timeline, Math.max(firstNote, lastNote - 0.01)),
    };
  });
}

export function sectionNotes(timeline: Timeline, section: LearnSection): TimelineNote[] {
  const ids = new Set(section.noteIds);
  return timeline.notes.filter((n) => ids.has(n.id)).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
