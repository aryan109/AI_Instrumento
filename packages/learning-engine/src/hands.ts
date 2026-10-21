/**
 * Hand selection (plan L3.6): practise the right hand, the left hand, or both, "when parts allow".
 *
 * Built from the full timeline (selection "all"), keeping piano parts only (piano role, or a part
 * named like a hand: "Left Hand", "LH", "Piano") — a guitar or string part is accompaniment:
 *   - two or more piano parts: the lead part is the right hand, the other piano parts the left
 *   - one piano part covering both hands (one track): split at middle C, marked as estimated
 * Note ids, times and phrases are kept, so sections, scoring and history work unchanged.
 */
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';

export type HandChoice = 'R' | 'L' | 'both';

export interface HandsTimeline {
  timeline: Timeline;
  /** hands came from a pitch split, not from separate parts */
  estimated: boolean;
  right: number;
  left: number;
}

const SPLIT = 60; // middle C: below = left hand
const PIANO = new Set(['PIANO_LEAD', 'PIANO']);
/** part names that say they are a piano hand even without a piano program (common in exports) */
const HAND_NAME = /(left|right)\s*hand|(^|[^a-z])(lh|rh)([^a-z]|$)|piano|keys|keyboard/i;
const isPianoPart = (p: { role: string; name: string }) => PIANO.has(p.role) || (p.role !== 'GUITAR' && p.role !== 'DRUMS' && !/bass/i.test(p.name) && HAND_NAME.test(p.name));

function withNotes(tl: Timeline, notes: TimelineNote[]): Timeline {
  const pitches = notes.map((n) => n.pitch);
  return {
    ...tl,
    notes,
    meta: {
      ...tl.meta,
      noteCount: notes.length,
      pitchMin: pitches.length ? Math.min(...pitches) : tl.meta.pitchMin,
      pitchMax: pitches.length ? Math.max(...pitches) : tl.meta.pitchMax,
      firstNote: notes.length ? Math.min(...notes.map((n) => n.start)) : tl.meta.firstNote,
      lastNote: notes.length ? Math.max(...notes.map((n) => n.end)) : tl.meta.lastNote,
    },
  };
}

/** both hands of the piano, or null when the song has only one hand to practise */
export function pianoHands(all: Timeline): HandsTimeline | null {
  const piano = new Set(all.parts.filter((p) => p.included && isPianoPart(p)).map((p) => p.id));
  const lead = all.parts.find((p) => p.role === 'PIANO_LEAD')?.id;
  const notes = all.notes.filter((n) => piano.has(n.part));
  if (!notes.length) return null;
  let estimated = false;
  let assigned: TimelineNote[];
  if (piano.size >= 2) {
    assigned = notes.map((n) => ({ ...n, hand: n.part === lead ? 'R' : 'L' }));
  } else {
    // one piano part: does it really hold two hands? (notes well below and well above middle C)
    const low = notes.filter((n) => n.pitch < SPLIT - 2).length;
    const high = notes.filter((n) => n.pitch >= SPLIT + 2).length;
    if (low < 4 || high < 4 || low < notes.length * 0.15) return null;
    estimated = true;
    assigned = notes.map((n) => ({ ...n, hand: n.pitch < SPLIT ? 'L' : 'R' }));
  }
  const right = assigned.filter((n) => n.hand === 'R').length;
  const left = assigned.length - right;
  if (!right || !left) return null;
  return { timeline: withNotes(all, assigned), estimated, right, left };
}

/** the notes of one hand (or both) */
export function forHand(tl: Timeline, hand: HandChoice): Timeline {
  if (hand === 'both') return tl;
  return withNotes(tl, tl.notes.filter((n) => n.hand === hand));
}
