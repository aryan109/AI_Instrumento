/**
 * The Letters view: a section written as one flat line of note letters, like a caption,
 * e.g. "C C C   G E F   D D E". Letters only (no octave number); notes played together are one
 * token ("C+E"); a rest gets a wider gap and a new phrase starts a new line.
 * Tokens line up one-to-one with Practise's wait steps (same chord grouping), so the same index
 * highlights the note to press.
 */
import type { TimelineNote } from '@keysutra/timeline-schema';

const LETTERS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** same as wait.ts: notes starting this close together are one chord */
const CHORD_SEC = 0.03;
/** a silence of at least this many beats shows as a rest */
const REST_BEATS = 0.5;
/** a silence of at least this many beats starts a new line, like a new phrase does */
const BREAK_BEATS = 2;

export const letter = (pitch: number) => LETTERS[((pitch % 12) + 12) % 12];

export interface LetterToken {
  text: string;
  /** song seconds */
  start: number;
  noteIds: number[];
  /** what comes before it: nothing special, a rest, or a new line */
  before: 'note' | 'rest' | 'line';
}

export function letterLine(notes: TimelineNote[], bpm: number): LetterToken[] {
  const beat = 60 / (bpm > 0 ? bpm : 100);
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const groups: TimelineNote[][] = [];
  for (const n of sorted) {
    const g = groups[groups.length - 1];
    if (g && n.start - g[0].start < CHORD_SEC) g.push(n);
    else groups.push([n]);
  }
  return groups.map((g, i) => {
    const prev = groups[i - 1];
    let before: LetterToken['before'] = 'note';
    if (prev) {
      const silence = g[0].start - Math.max(...prev.map((n) => n.end));
      if (g[0].phraseId !== prev[0].phraseId || silence >= BREAK_BEATS * beat) before = 'line';
      else if (silence >= REST_BEATS * beat) before = 'rest';
    }
    const pitches = [...new Set(g.map((n) => n.pitch))].sort((a, b) => a - b);
    return { text: pitches.map(letter).join('+'), start: g[0].start, noteIds: g.map((n) => n.id), before };
  });
}

/** the token sounding at song time t (−1 before the first) */
export function tokenAt(tokens: LetterToken[], t: number): number {
  let i = -1;
  for (let k = 0; k < tokens.length && tokens[k].start <= t + 0.02; k++) i = k;
  return i;
}

/** the line as plain text, as the learner reads it (for tests and screen readers) */
export function asText(tokens: LetterToken[]): string {
  return tokens.map((t, i) => (i === 0 ? '' : t.before === 'line' ? '\n' : t.before === 'rest' ? '   ' : ' ') + t.text).join('');
}
