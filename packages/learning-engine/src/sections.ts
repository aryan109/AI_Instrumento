/**
 * Learning sections over the Performance Timeline (v1, seconds), the data the app renders.
 * The grouping is the shared `planSections` algorithm (music-core); this file only adapts it to
 * playback windows, bar labels and stable keys.
 */
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import { planSections, repeatsOf, sizeOptions, SECTION_SIZES, type SectionSize } from '@keysutra/music-core';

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
  /** song-form label ("A", "Chorus") when the sections follow the song form */
  label?: string;
  /** the earlier section whose melody this one repeats (same intervals and rhythm, any pitch) */
  repeatOf?: number;
}

export interface SectionOptions {
  size: SectionSize;
  /** lead-in before the first note, in beats */
  leadInBeats: number;
  /** manual boundary edits on top of the automatic sections */
  edits?: SectionEdits;
  /**
   * Song form (P5.3): start times (song seconds) of the reviewed song sections, with their labels.
   * When given, practice sections follow the song's own sections instead of the size heuristic.
   */
  form?: { start: number; label: string }[];
  /**
   * Lesson steps (C6.1): the note ids each section starts on, with optional names. When given,
   * they replace the automatic sections (manual edits still apply on top).
   */
  steps?: { startNoteId: number; name?: string }[];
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
  const auto = opts.steps?.length
    ? stepGroups(timeline, opts.steps.map((st) => st.startNoteId))
    : opts.form?.length
      ? formGroups(timeline, opts.form, beatSec)
      : (trackGroups(timeline) ?? planSections(items, sizeOptions(opts.size, beatSec)).map((g) => g.map((x) => x.note)));
  const groups = opts.edits ? applySectionEdits(timeline, auto, opts.edits) : auto;
  const sections = groups.map((g, i) => makeSection(timeline, g, i, i, opts.leadInBeats));
  // a section that repeats an earlier one (motif matching, plan L1.5): the learner already knows it
  repeatsOf(groups, beatSec).forEach((j, i) => {
    if (j !== null) sections[i].repeatOf = j;
  });
  if (opts.steps?.length) {
    const named = new Map(opts.steps.map((st) => [st.startNoteId, st.name?.trim()]));
    for (const sec of sections) {
      const name = sec.noteIds.map((id) => named.get(id)).find((n) => n);
      if (name) {
        sec.label = name;
        sec.name = `${sec.index + 1} · ${name}`;
      }
    }
  }
  if (opts.form?.length) {
    const form = [...opts.form].sort((a, b) => a.start - b.start);
    for (const s of sections) {
      const f = form.filter((x) => x.start <= s.firstNote + FORM_SLACK * beatSec).pop() ?? form[0];
      s.label = f.label;
      s.name = `${s.name} · ${f.label}`;
    }
  }
  return sections;
}

/** a track longer than this share of the song is a part (a hand, an instrument), not a phrase */
const PHRASE_TRACK_MAX_SHARE = 0.4;

/**
 * Some files keep one phrase per track, played one after another. Then each track is a section,
 * in song order (by its middle note, so a phrase that starts under the previous one's tail still
 * comes after it). Null when the notes do not look like that.
 */
export function trackGroups(timeline: Timeline): TimelineNote[][] | null {
  const byTrack = new Map<number, TimelineNote[]>();
  for (const n of timeline.notes) {
    if (n.track === undefined) return null;
    if (!byTrack.has(n.track)) byTrack.set(n.track, []);
    byTrack.get(n.track)!.push(n);
  }
  if (byTrack.size < 3) return null;
  const first = Math.min(...timeline.notes.map((n) => n.start));
  const song = Math.max(...timeline.notes.map((n) => n.end)) - first;
  const groups = [...byTrack.values()].map((g) => [...g].sort((a, b) => a.start - b.start || a.pitch - b.pitch));
  for (const g of groups) {
    const span = Math.max(...g.map((n) => n.end)) - g[0].start;
    if (span > PHRASE_TRACK_MAX_SHARE * song) return null;
  }
  const middle = (g: TimelineNote[]) => g[(g.length - 1) >> 1].start;
  return groups.sort((a, b) => middle(a) - middle(b));
}

/** split the notes (by onset, chords kept together) where a step's start note sounds */
function stepGroups(timeline: Timeline, startIds: number[]): TimelineNote[][] {
  const starts = new Set(startIds);
  const out: TimelineNote[][] = [];
  for (const g of onsets(timeline)) {
    if (!out.length || g.some((n) => starts.has(n.id))) out.push([...g]);
    else out[out.length - 1].push(...g);
  }
  return out;
}

/** a note just before a section's downbeat (a pickup) still belongs to the new section */
const FORM_SLACK = 0.5;

/** split the notes (by onset, chords kept together) at each song-section start */
function formGroups(timeline: Timeline, form: { start: number }[], beatSec: number): TimelineNote[][] {
  const starts = [...new Set(form.map((f) => f.start))].sort((a, b) => a - b).slice(1);
  const out: TimelineNote[][] = [];
  let k = 0;
  for (const g of onsets(timeline)) {
    let opened = false;
    while (k < starts.length && g[0].start >= starts[k] - FORM_SLACK * beatSec) {
      k++;
      opened = true;
    }
    if (!out.length || (opened && out[out.length - 1].length)) out.push([...g]);
    else out[out.length - 1].push(...g);
  }
  return out;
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

// ------------------------------------------------------------------------------------ manual edits

/**
 * Learner/teacher edits on top of the automatic sections (plan L1.5). Stored as overrides, never as
 * a rewrite: `add` / `remove` are note ids where a section starts. Boundaries always fall on an
 * onset (a chord is never split), so every note stays in exactly one section and none is empty.
 */
export interface SectionEdits {
  add: number[];
  remove: number[];
}

export const NO_EDITS: SectionEdits = { add: [], remove: [] };

/** notes in time order, grouped by onset (chords together) */
function onsets(timeline: Timeline): TimelineNote[][] {
  const sorted = [...timeline.notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const out: TimelineNote[][] = [];
  for (const n of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(n.start - last[0].start) < 1e-6) last.push(n);
    else out.push([n]);
  }
  return out;
}

export function applySectionEdits(timeline: Timeline, groups: TimelineNote[][], edits: SectionEdits): TimelineNote[][] {
  if (!edits.add.length && !edits.remove.length) return groups;
  const ons = onsets(timeline);
  const onsetOf = new Map<number, number>();
  ons.forEach((g, i) => g.forEach((n) => onsetOf.set(n.id, i)));
  const starts = new Set<number>();
  for (const g of groups.slice(1)) {
    const first = Math.min(...g.map((n) => onsetOf.get(n.id) ?? Infinity));
    if (Number.isFinite(first)) starts.add(first);
  }
  for (const id of edits.remove) {
    const i = onsetOf.get(id);
    if (i !== undefined) starts.delete(i);
  }
  for (const id of edits.add) {
    const i = onsetOf.get(id);
    if (i !== undefined && i > 0) starts.add(i);
  }
  const out: TimelineNote[][] = [];
  ons.forEach((g, i) => {
    if (i === 0 || starts.has(i)) out.push([...g]);
    else out[out.length - 1].push(...g);
  });
  return out;
}

const firstId = (s: LearnSection) => s.noteIds[0];
const dedupe = (xs: number[]) => [...new Set(xs)];

/** split a section in two at its widest gap between onsets (or in the middle) */
export function splitSectionEdit(timeline: Timeline, sections: LearnSection[], index: number, edits: SectionEdits): SectionEdits {
  const s = sections[index];
  const ids = new Set(s.noteIds);
  const ons = onsets(timeline).filter((g) => ids.has(g[0].id));
  if (ons.length < 2) return edits;
  let best = Math.floor(ons.length / 2);
  let bestGap = -1;
  for (let i = 1; i < ons.length; i++) {
    const gap = ons[i][0].start - Math.max(...ons[i - 1].map((n) => n.end));
    const balance = Math.min(i, ons.length - i) / ons.length; // avoid 1-note slivers
    const score = gap + balance * 0.5;
    if (score > bestGap) {
      bestGap = score;
      best = i;
    }
  }
  const at = ons[best][0].id;
  return { add: dedupe([...edits.add, at]), remove: edits.remove.filter((x) => x !== at) };
}

/** join a section with the one after it */
export function mergeSectionEdit(sections: LearnSection[], index: number, edits: SectionEdits): SectionEdits {
  const next = sections[index + 1];
  if (!next) return edits;
  const at = firstId(next);
  return { add: edits.add.filter((x) => x !== at), remove: dedupe([...edits.remove, at]) };
}

/** move the start of section `index` (≥ 1) by one onset: -1 = earlier, +1 = later */
export function moveBoundaryEdit(timeline: Timeline, sections: LearnSection[], index: number, delta: -1 | 1, edits: SectionEdits): SectionEdits {
  if (index < 1 || !sections[index]) return edits;
  const ons = onsets(timeline);
  const pos = ons.findIndex((g) => g.some((n) => n.id === firstId(sections[index])));
  const target = pos + delta;
  const prevStart = ons.findIndex((g) => g.some((n) => n.id === firstId(sections[index - 1])));
  const nextStart = sections[index + 1] ? ons.findIndex((g) => g.some((n) => n.id === firstId(sections[index + 1]))) : ons.length;
  // keep both neighbours non-empty
  if (target <= prevStart || target >= nextStart) return edits;
  const from = ons[pos][0].id;
  const to = ons[target][0].id;
  return { add: dedupe([...edits.add.filter((x) => x !== from), to]), remove: dedupe([...edits.remove.filter((x) => x !== to), from]) };
}
