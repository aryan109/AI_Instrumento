/**
 * Learning sections over the Performance Timeline (v1, seconds), the data the app renders.
 * The grouping is the shared `planSections` algorithm (music-core); this file only adapts it to
 * playback windows, bar labels and stable keys.
 */
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import { planSections, sizeOptions, SECTION_SIZES, type SectionSize } from '@keysutra/music-core';

export { SECTION_SIZES, type SectionSize };

export interface LearnSection {
  /** first section index (a joined range starts here) */
  index: number;
  /** last section index (== index for a single section) */
  toIndex: number;
  name: string;
  /**
   * Stable identity independent of section size: first and last note ids. Saved results use it,
   * so changing the section size never mixes up history.
   */
  key: string;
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
  size: SectionSize;
  /** lead-in before the first note, in beats */
  leadInBeats: number;
}

export const DEFAULT_SECTION_OPTIONS: SectionOptions = { size: 'medium', leadInBeats: 2 };

export function barAt(timeline: Timeline, t: number): number {
  const beats = timeline.beats;
  if (!beats.length) return 1;
  if (t < beats[0].t) return beats[0].bar;
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (beats[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return beats[lo].bar;
}

function makeSection(timeline: Timeline, notes: TimelineNote[], index: number, toIndex: number, leadInBeats: number): LearnSection {
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const beatSec = 60 / (timeline.meta.bpm || 120);
  const firstNote = sorted[0].start;
  const lastNote = Math.max(...sorted.map((n) => n.end));
  return {
    index,
    toIndex,
    name: index === toIndex ? `Section ${index + 1}` : `Sections ${index + 1}–${toIndex + 1}`,
    key: `n${sorted[0].id}-${sorted[sorted.length - 1].id}`,
    noteIds: sorted.map((n) => n.id),
    noteCount: sorted.length,
    firstNote,
    lastNote,
    start: Math.max(timeline.meta.trimStart, firstNote - leadInBeats * beatSec),
    end: lastNote + 0.6,
    startBar: barAt(timeline, firstNote),
    endBar: barAt(timeline, Math.max(firstNote, lastNote - 0.01)),
  };
}

export function buildSections(timeline: Timeline, options: Partial<SectionOptions> = {}): LearnSection[] {
  const opts = { ...DEFAULT_SECTION_OPTIONS, ...options };
  if (!timeline.notes.length) return [];
  const beatSec = 60 / (timeline.meta.bpm || 120);
  const items = timeline.notes.map((n) => ({ id: n.id, start: n.start, end: n.end, phrase: n.phraseId, note: n }));
  const groups = planSections(items, sizeOptions(opts.size, beatSec));
  return groups.map((g, i) => makeSection(timeline, g.map((x) => x.note), i, i, opts.leadInBeats));
}

/** one practice unit spanning sections from..to (inclusive), e.g. "Sections 1–3" */
export function joinSections(timeline: Timeline, sections: LearnSection[], from: number, to: number, leadInBeats = DEFAULT_SECTION_OPTIONS.leadInBeats): LearnSection {
  if (from === to) return sections[from];
  const ids = new Set(sections.slice(from, to + 1).flatMap((s) => s.noteIds));
  return makeSection(timeline, timeline.notes.filter((n) => ids.has(n.id)), from, to, leadInBeats);
}

export function sectionNotes(timeline: Timeline, section: LearnSection): TimelineNote[] {
  const ids = new Set(section.noteIds);
  return timeline.notes.filter((n) => ids.has(n.id)).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}
