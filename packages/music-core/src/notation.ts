/**
 * Rhythm notation: turn performed notes (seconds) into measures of standard note values.
 *
 * Pure and deterministic. Steps:
 *   1. map seconds to beats with the timeline's beat grid (follows tempo changes, extrapolates at the ends)
 *   2. quantize onsets/releases to a 16th grid; same-onset notes become a chord
 *   3. each event lasts until its release or the next onset (whichever comes first); gaps become rests
 *   4. split at barlines (tied notes, separate rests), then into standard values (whole … 16th,
 *      dotted where they fit) aligned so values of a beat or longer start on a beat
 * Rendering (VexFlow, the web app) only reads the output.
 */

export interface NotationNoteInput {
  id: number;
  pitch: number;
  start: number;
  end: number;
}

export interface BeatMark {
  t: number;
  bar: number;
  beat: number;
}

export type NoteValue = 'w' | 'h' | 'q' | '8' | '16';

export interface NotationEvent {
  kind: 'note' | 'rest';
  /** sorted low → high; empty for rests */
  pitches: number[];
  noteIds: number[];
  /** position in the measure, in 16ths */
  start: number;
  dur: number;
  value: NoteValue;
  dots: 0 | 1;
  /** tie this piece to the next piece of the same note */
  tieToNext: boolean;
  /** first piece of the note (the onset you play); false for tied continuations */
  onset: boolean;
  /** song seconds of this piece's start (for cursors) */
  time: number;
}

export interface NotationMeasure {
  bar: number;
  beatsPerBar: number;
  beatUnit: number;
  /** measure length in 16ths */
  length: number;
  startTime: number;
  endTime: number;
  events: NotationEvent[];
}

export interface NotationOptions {
  /** [numerator, denominator] used where the beat grid does not say */
  timeSig: [number, number];
  /** fallback tempo when there is no beat grid */
  bpm: number;
  /** 16ths per beat (4 = 16th-note grid) */
  grid: number;
  /** absorb gaps shorter than an eighth (or half the time to the next note) into the note */
  legato: boolean;
}

const DEFAULTS: NotationOptions = { timeSig: [4, 4], bpm: 120, grid: 4, legato: true };

// standard values in 16ths, longest first (dotted included)
const VALUES: { len: number; value: NoteValue; dots: 0 | 1; base: number }[] = [
  { len: 16, value: 'w', dots: 0, base: 16 },
  { len: 12, value: 'h', dots: 1, base: 8 },
  { len: 8, value: 'h', dots: 0, base: 8 },
  { len: 6, value: 'q', dots: 1, base: 4 },
  { len: 4, value: 'q', dots: 0, base: 4 },
  { len: 3, value: '8', dots: 1, base: 2 },
  { len: 2, value: '8', dots: 0, base: 2 },
  { len: 1, value: '16', dots: 0, base: 1 },
];

/** seconds ↔ beats over a (possibly irregular) beat grid */
export class BeatClock {
  private readonly ts: number[];
  private readonly spb: number;
  constructor(beats: BeatMark[], bpm: number) {
    this.ts = beats.map((b) => b.t);
    this.spb = 60 / (bpm || 120);
  }
  toBeats(t: number): number {
    const ts = this.ts;
    if (ts.length < 2) return (t - (ts[0] ?? 0)) / this.spb;
    if (t <= ts[0]) return (t - ts[0]) / (ts[1] - ts[0]);
    const last = ts.length - 1;
    if (t >= ts[last]) return last + (t - ts[last]) / (ts[last] - ts[last - 1]);
    let lo = 0;
    let hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] <= t) lo = mid;
      else hi = mid;
    }
    return lo + (t - ts[lo]) / (ts[lo + 1] - ts[lo]);
  }
  toSeconds(b: number): number {
    const ts = this.ts;
    if (ts.length < 2) return (ts[0] ?? 0) + b * this.spb;
    const last = ts.length - 1;
    if (b <= 0) return ts[0] + b * (ts[1] - ts[0]);
    if (b >= last) return ts[last] + (b - last) * (ts[last] - ts[last - 1]);
    const i = Math.floor(b);
    return ts[i] + (b - i) * (ts[i + 1] - ts[i]);
  }
}

/** split a duration starting at `pos` (16ths in the measure) into standard values */
export function splitDuration(pos: number, dur: number, beatLen = 4, rest = false): { len: number; value: NoteValue; dots: 0 | 1 }[] {
  const out: { len: number; value: NoteValue; dots: 0 | 1 }[] = [];
  let p = pos;
  let left = dur;
  while (left > 0) {
    const pick =
      VALUES.find((v) => {
        if (v.len > left) return false;
        // rests are never dotted and start on their own value (a half rest on beat 1 or 3)
        if (rest && v.dots) return false;
        // values of a beat or longer start on a beat; shorter ones on their own grid
        const align = rest ? v.base : Math.min(v.base, beatLen);
        if (p % align !== 0) return false;
        // a dotted value must not cross the next beat boundary unless it starts on a beat
        if (v.dots && v.len < beatLen * 2 && p % beatLen !== 0 && Math.floor(p / beatLen) !== Math.floor((p + v.len - 1) / beatLen)) return false;
        return true;
      }) ?? VALUES[VALUES.length - 1];
    out.push({ len: pick.len, value: pick.value, dots: pick.dots });
    p += pick.len;
    left -= pick.len;
  }
  return out;
}

interface RawEvent {
  kind: 'note' | 'rest';
  pitches: number[];
  noteIds: number[];
  /** absolute 16ths from the first measure start */
  start: number;
  dur: number;
}

/**
 * Notate `notes` (any subset of the song) in whole measures.
 * `beats` is the timeline beat grid; measure starts are its `beat === 1` marks.
 */
export function notate(notes: NotationNoteInput[], beats: BeatMark[], options: Partial<NotationOptions> = {}): NotationMeasure[] {
  const o = { ...DEFAULTS, ...options };
  if (!notes.length) return [];
  const clock = new BeatClock(beats, o.bpm);
  const g = o.grid;
  const [num, den] = o.timeSig;
  const beatsPerBar = num;
  // which grid beat index is a downbeat, and its bar number
  const downIdx = beats.findIndex((b) => b.beat === 1);
  const phase = downIdx >= 0 ? downIdx : 0;
  const barAtPhase = downIdx >= 0 ? beats[downIdx].bar : 1;

  const q = (t: number) => Math.round(clock.toBeats(t) * g);
  const sorted = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch);

  // chords: same quantized onset
  const groups: { on: number; off: number; pitches: number[]; ids: number[] }[] = [];
  for (const n of sorted) {
    const on = q(n.start);
    const off = Math.max(on + 1, q(n.end));
    const last = groups[groups.length - 1];
    if (last && last.on === on) {
      if (!last.pitches.includes(n.pitch)) last.pitches.push(n.pitch);
      last.ids.push(n.id);
      last.off = Math.max(last.off, off);
    } else groups.push({ on, off, pitches: [n.pitch], ids: [n.id] });
  }

  const barLen = beatsPerBar * g;
  const measureOf = (pos: number) => Math.floor((pos - phase * g) / barLen);
  const firstM = measureOf(groups[0].on);
  const lastOff = Math.max(...groups.map((x, i) => Math.min(x.off, groups[i + 1]?.on ?? Infinity)));
  const lastM = measureOf(lastOff - 1);
  const origin = phase * g + firstM * barLen; // absolute 16ths of the first measure start

  // events in absolute 16ths, rests filling the gaps
  const raw: RawEvent[] = [];
  let cursor = origin;
  groups.forEach((x, i) => {
    const next = groups[i + 1]?.on ?? Infinity;
    let off = Math.min(x.off, next);
    // detached playing: a short gap before the next note is articulation, not a written rest
    if (o.legato && Number.isFinite(next) && next - off < Math.max(2, (next - x.on) / 2)) off = next;
    if (x.on > cursor) raw.push({ kind: 'rest', pitches: [], noteIds: [], start: cursor, dur: x.on - cursor });
    raw.push({ kind: 'note', pitches: [...x.pitches].sort((a, b) => a - b), noteIds: x.ids, start: x.on, dur: Math.max(1, off - x.on) });
    cursor = x.on + Math.max(1, off - x.on);
  });
  const end = origin + (lastM - firstM + 1) * barLen;
  if (cursor < end) raw.push({ kind: 'rest', pitches: [], noteIds: [], start: cursor, dur: end - cursor });

  const toSec = (abs: number) => clock.toSeconds(abs / g);
  const measures: NotationMeasure[] = [];
  for (let m = 0; m <= lastM - firstM; m++) {
    const ms = origin + m * barLen;
    measures.push({
      bar: barAtPhase + firstM + m,
      beatsPerBar,
      beatUnit: den,
      length: barLen,
      startTime: toSec(ms),
      endTime: toSec(ms + barLen),
      events: [],
    });
  }

  for (const ev of raw) {
    let pos = ev.start;
    let left = ev.dur;
    let first = true;
    while (left > 0) {
      const mi = Math.floor((pos - origin) / barLen);
      const measure = measures[mi];
      if (!measure) break;
      const inBar = pos - (origin + mi * barLen);
      const chunk = Math.min(left, barLen - inBar);
      // a rest filling a whole measure is one whole-measure rest
      const pieces = ev.kind === 'rest' && chunk === barLen && inBar === 0 ? [{ len: barLen, value: 'w' as NoteValue, dots: 0 as const }] : splitDuration(inBar, chunk, g, ev.kind === 'rest');
      let p = inBar;
      pieces.forEach((piece, k) => {
        const isLastPiece = k === pieces.length - 1 && left - chunk === 0;
        measure.events.push({
          kind: ev.kind,
          pitches: ev.pitches,
          noteIds: ev.noteIds,
          start: p,
          dur: piece.len,
          value: piece.value,
          dots: piece.dots,
          tieToNext: ev.kind === 'note' && !isLastPiece,
          onset: ev.kind === 'note' && first && k === 0,
          time: toSec(origin + mi * barLen + p),
        });
        p += piece.len;
      });
      first = false;
      pos += chunk;
      left -= chunk;
    }
  }
  return measures;
}

// ------------------------------------------------------------------ key signatures and spelling

/** major key per tonic pitch class, choosing the spelling with fewer accidentals */
const MAJOR_KEYS: { name: string; fifths: number }[] = [
  { name: 'C', fifths: 0 },
  { name: 'Db', fifths: -5 },
  { name: 'D', fifths: 2 },
  { name: 'Eb', fifths: -3 },
  { name: 'E', fifths: 4 },
  { name: 'F', fifths: -1 },
  { name: 'F#', fifths: 6 },
  { name: 'G', fifths: 1 },
  { name: 'Ab', fifths: -4 },
  { name: 'A', fifths: 3 },
  { name: 'Bb', fifths: -2 },
  { name: 'B', fifths: 5 },
];

export function keySignatureFor(tonicPc: number | null | undefined): { name: string; fifths: number } {
  return MAJOR_KEYS[(((tonicPc ?? 0) % 12) + 12) % 12];
}

const SHARP_NAMES = ['c', 'c#', 'd', 'd#', 'e', 'f', 'f#', 'g', 'g#', 'a', 'a#', 'b'];
const FLAT_NAMES = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];

/** VexFlow-style key ("db/4") spelled to suit the key signature */
export function spellPitch(pitch: number, fifths: number): string {
  const pc = pitch % 12;
  let octave = Math.floor(pitch / 12) - 1;
  let name = (fifths < 0 ? FLAT_NAMES : SHARP_NAMES)[pc];
  // in keys with 6+ sharps, F is spelled E#; with 6+ flats, B is spelled Cb
  if (fifths >= 6 && pc === 5) name = 'e#';
  if (fifths <= -6 && pc === 11) {
    name = 'cb';
    octave += 1;
  }
  return `${name}/${octave}`;
}
