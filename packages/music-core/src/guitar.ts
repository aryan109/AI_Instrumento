/**
 * Guitar for the composer (plan C6.3b) and the guitar view: chord shapes (open and barre) for any
 * chord, string / fret positions for notes (a lead line with little hand movement), strum and
 * fingerpicking patterns, and plain-text tablature. Standard tuning, all pure and deterministic.
 */
import { chordPcs, chordLabel, type CompChord, type KeyInfo } from './theory';

/** open strings low → high: E2 A2 D3 G3 B3 E4 */
export const TUNING = [40, 45, 50, 55, 59, 64] as const;
export const STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'] as const;
export const MAX_FRET = 15;

export interface ChordShape {
  /** per string low → high; -1 = not played */
  frets: number[];
  /** lowest fretted fret (1 for open shapes), for drawing the diagram */
  baseFret: number;
  barre?: { fret: number; from: number; to: number };
  open: boolean;
  /** lower is easier */
  difficulty: number;
}

type Tpl = number[];
const X = -1;
// moveable templates (offsets from the barre fret); root on the low E (E-shape) or A string (A-shape)
const E_SHAPE: Record<string, Tpl> = {
  'maj:': [0, 2, 2, 1, 0, 0],
  'min:': [0, 2, 2, 0, 0, 0],
  'maj:7': [0, 2, 0, 1, 0, 0],
  'min:m7': [0, 2, 0, 0, 0, 0],
  'maj:maj7': [0, 2, 1, 1, 0, 0],
  'maj:sus4': [0, 2, 2, 2, 0, 0],
  'maj:sus2': [0, 2, 4, 4, 0, 0],
  'maj:add9': [0, 2, 2, 1, 0, 2],
  'maj:6': [0, 2, 2, 1, 2, 0],
  'min:m6': [0, 2, 2, 0, 2, 0],
  'dim:': [0, 1, 2, 0, X, X],
};
const A_SHAPE: Record<string, Tpl> = {
  'maj:': [X, 0, 2, 2, 2, 0],
  'min:': [X, 0, 2, 2, 1, 0],
  'maj:7': [X, 0, 2, 0, 2, 0],
  'min:m7': [X, 0, 2, 0, 1, 0],
  'maj:maj7': [X, 0, 2, 1, 2, 0],
  'maj:sus2': [X, 0, 2, 2, 0, 0],
  'maj:sus4': [X, 0, 2, 2, 3, 0],
  'maj:add9': [X, 0, 2, 4, 2, 0],
  'maj:6': [X, 0, 2, 2, 2, 2],
  'min:m6': [X, 0, 2, 2, 1, 2],
  'dim:': [X, 0, 1, 2, 1, X],
};
// the well-known open chords that are not just a template at fret 0 (root pc : quality : ext)
const OPEN: Record<string, Tpl[]> = {
  '0:maj:': [[X, 3, 2, 0, 1, 0]],
  '0:maj:7': [[X, 3, 2, 3, 1, 0]],
  '0:maj:maj7': [[X, 3, 2, 0, 0, 0]],
  '0:maj:add9': [[X, 3, 2, 0, 3, 0]],
  '7:maj:': [[3, 2, 0, 0, 0, 3]],
  '7:maj:7': [[3, 2, 0, 0, 0, 1]],
  '7:maj:maj7': [[3, 2, 0, 0, 0, 2]],
  '7:maj:add9': [[3, 0, 0, 2, 0, 3]],
  '7:maj:sus4': [[3, 3, 0, 0, 1, 3]],
  '2:maj:': [[X, X, 0, 2, 3, 2]],
  '2:min:': [[X, X, 0, 2, 3, 1]],
  '2:maj:7': [[X, X, 0, 2, 1, 2]],
  '2:min:m7': [[X, X, 0, 2, 1, 1]],
  '2:maj:maj7': [[X, X, 0, 2, 2, 2]],
  '2:maj:sus2': [[X, X, 0, 2, 3, 0]],
  '2:maj:sus4': [[X, X, 0, 2, 3, 3]],
  '5:maj:maj7': [[X, X, 3, 2, 1, 0]],
  '11:maj:7': [[X, 2, 1, 2, 0, 2]],
};

const keyOf = (c: CompChord) => `${c.quality}:${c.ext ?? ''}`;

export function sounding(frets: number[]): number[] {
  return frets.flatMap((f, s) => (f < 0 ? [] : [TUNING[s] + f]));
}

/** a shape is right when every note belongs to the chord and the root (and third, unless sus) sound */
export function shapeFits(frets: number[], c: CompChord): boolean {
  const pcs = chordPcs(c);
  const got = new Set(sounding(frets).map((p) => p % 12));
  if (![...got].every((p) => pcs.includes(p))) return false;
  if (!got.has(c.root)) return false;
  if (c.ext !== 'sus2' && c.ext !== 'sus4' && !got.has(pcs[1])) return false;
  // the lowest sounding note is the root (no accidental inversions)
  const low = Math.min(...sounding(frets));
  return low % 12 === c.root;
}

function build(frets: number[], open: boolean): ChordShape {
  const fretted = frets.filter((f) => f > 0);
  const min = fretted.length ? Math.min(...fretted) : 1;
  const max = fretted.length ? Math.max(...frets) : 0;
  // a barre: the lowest fretted fret held on 2+ strings with nothing open above it
  let barre: ChordShape['barre'];
  if (!open && min > 0) {
    const on = frets.map((f, s) => (f === min ? s : -1)).filter((s) => s >= 0);
    if (on.length >= 2) barre = { fret: min, from: on[0], to: 5 };
  }
  const span = max - (fretted.length ? min : 0);
  const difficulty = (open ? 0 : 4) + (barre ? 3 : 0) + span * 0.5 + (open ? 0 : min * 0.15) + frets.filter((f) => f < 0).length * 0.1;
  return { frets, baseFret: open || max <= 4 ? 1 : min, barre, open, difficulty: Math.round(difficulty * 100) / 100 };
}

/** every shape found for a chord, easiest first */
export function chordShapes(c: CompChord): ChordShape[] {
  const out: ChordShape[] = [];
  const seen = new Set<string>();
  const add = (frets: number[], open: boolean) => {
    const k = frets.join(',');
    if (seen.has(k) || frets.some((f) => f > MAX_FRET) || !shapeFits(frets, c)) return;
    seen.add(k);
    out.push(build(frets, open));
  };
  for (const t of OPEN[`${c.root}:${keyOf(c)}`] ?? []) add(t, true);
  const tryTpl = (tpl: Tpl | undefined, rootString: number) => {
    if (!tpl) return;
    const r = (((c.root - TUNING[rootString]) % 12) + 12) % 12;
    for (const at of [r, r + 12]) add(tpl.map((v) => (v < 0 ? -1 : v + at)), at === 0);
  };
  tryTpl(E_SHAPE[keyOf(c)], 0);
  tryTpl(A_SHAPE[keyOf(c)], 1);
  // a chord we have no template for: fall back to the plain triad's shapes
  if (!out.length && c.ext) return chordShapes({ root: c.root, quality: c.quality });
  return out.sort((a, b) => a.difficulty - b.difficulty);
}

export const bestShape = (c: CompChord) => chordShapes(c)[0];

// ------------------------------------------------------------------ note positions

export interface TabNote {
  tick: number;
  dur: number;
  pitch: number;
  velocity: number;
  /** 0 = low E … 5 = high e */
  string: number;
  fret: number;
}

export function positions(pitch: number, maxFret = MAX_FRET): { string: number; fret: number }[] {
  const out: { string: number; fret: number }[] = [];
  TUNING.forEach((open, s) => {
    const f = pitch - open;
    if (f >= 0 && f <= maxFret) out.push({ string: s, fret: f });
  });
  return out;
}

/** move a melody by whole octaves so as much of it as possible sits on the guitar */
export function fitToGuitar<T extends { pitch: number }>(notes: T[], lo = TUNING[0], hi = TUNING[5] + MAX_FRET): T[] {
  if (!notes.length) return notes;
  let best = 0;
  let bestScore = -1;
  for (const k of [-3, -2, -1, 0, 1, 2]) {
    const inside = notes.filter((n) => n.pitch + 12 * k >= lo && n.pitch + 12 * k <= hi).length;
    // prefer the middle of the neck when two octaves fit equally
    const mid = notes.reduce((a, n) => a + Math.abs(n.pitch + 12 * k - 64), 0) / notes.length;
    // never move notes that already fit: an octave shift only when it puts more notes on the neck
    const score = inside * 100 - mid - Math.abs(k) * 50;
    if (score > bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return notes.map((n) => {
    let p = n.pitch + 12 * best;
    while (p < lo) p += 12;
    while (p > hi) p -= 12;
    return { ...n, pitch: p };
  });
}

/**
 * A lead line in tab: one position per note chosen by dynamic programming so the hand moves as
 * little as possible (fret distance, string jumps, a mild cost for high frets; open strings are
 * free to reach). Notes sounding together are spread over different strings.
 */
export function leadTab(notes: { tick: number; dur: number; pitch: number; velocity: number }[]): TabNote[] {
  const fitted = fitToGuitar([...notes].sort((a, b) => a.tick - b.tick || b.pitch - a.pitch));
  // group notes that start together
  const groups: (typeof fitted)[] = [];
  for (const n of fitted) {
    const g = groups[groups.length - 1];
    if (g && g[0].tick === n.tick) g.push(n);
    else groups.push([n]);
  }
  // DP over (top note's position, hand position): the index finger sits at fret `h` and covers
  // h … h+3 without moving; open strings need no hand. Shifting the hand is what costs.
  type Cand = { string: number; fret: number };
  const cands: Cand[][] = groups.map((g) => {
    const c = positions(g[0].pitch);
    return c.length ? c : [{ string: 5, fret: Math.max(0, Math.min(MAX_FRET, g[0].pitch - TUNING[5])) }];
  });
  const H = MAX_FRET - 2; // hand positions 1 … H
  const hands = (c: Cand) => (c.fret === 0 ? Array.from({ length: H }, (_, i) => i + 1) : Array.from({ length: 4 }, (_, i) => c.fret - i).filter((h) => h >= 1 && h <= H));
  const shift = (a: number, b: number) => (a === b ? 0 : 1 + 0.5 * Math.abs(a - b));
  type Cell = { cost: number; back: [number, number] | null };
  const dp: Map<number, Cell>[][] = [];
  cands.forEach((cs, i) => {
    dp.push(
      cs.map((c, j) => {
        const m = new Map<number, Cell>();
        for (const h of hands(c)) {
          const local = c.fret * 0.02;
          if (i === 0) {
            m.set(h, { cost: local + (h - 1) * 0.08 + (c.fret === 0 ? 0.1 : 0), back: null });
            continue;
          }
          let best: Cell = { cost: Infinity, back: null };
          cands[i - 1].forEach((pc, k) =>
            dp[i - 1][k].forEach((cell, ph) => {
              const v = cell.cost + shift(ph, h) + Math.abs(pc.string - c.string) * 0.15 + local;
              if (v < best.cost) best = { cost: v, back: [k, ph] };
            }),
          );
          m.set(h, best);
        }
        void j;
        return m;
      }),
    );
  });
  const pick: number[] = new Array(cands.length).fill(0);
  if (cands.length) {
    let at: [number, number] | null = null;
    let bestCost = Infinity;
    dp[cands.length - 1].forEach((m, j) => m.forEach((cell, h) => {
      if (cell.cost < bestCost) {
        bestCost = cell.cost;
        at = [j, h];
      }
    }));
    for (let i = cands.length - 1; i >= 0 && at; i--) {
      const [j, h]: [number, number] = at;
      pick[i] = j;
      at = dp[i][j].get(h)!.back;
    }
  }
  const out: TabNote[] = [];
  groups.forEach((g, i) => {
    const top = cands[i][pick[i]];
    out.push({ ...g[0], ...top });
    const used = new Set([top.string]);
    for (const n of g.slice(1)) {
      // the other notes: the free string nearest the top note's hand position
      const opts = positions(n.pitch).filter((p) => !used.has(p.string));
      if (!opts.length) continue;
      const best = opts.reduce((a, b) => (Math.abs(b.fret - top.fret) < Math.abs(a.fret - top.fret) ? b : a));
      used.add(best.string);
      out.push({ ...n, ...best });
    }
  });
  return out;
}

// ------------------------------------------------------------------ rhythm guitar

export type StrumStep = 'D' | 'U' | '-';

export interface StrumPattern {
  id: string;
  name: string;
  /** steps per beat in `steps` (2 = eighths) */
  perBeat: number;
  /** one bar; length = beats × perBeat; 'fingers' patterns pick strings instead */
  steps: StrumStep[];
  fingers?: boolean;
  /** beats per bar this pattern is written for */
  beats: number;
}

const p = (s: string) => s.split('') as StrumStep[];
export const STRUM_PATTERNS: StrumPattern[] = [
  { id: 'downs', name: 'Down strums (quarters)', perBeat: 2, beats: 4, steps: p('D-D-D-D-') },
  { id: 'pop', name: 'Pop (D D U U D U)', perBeat: 2, beats: 4, steps: p('D-DU-UDU') },
  { id: 'folk', name: 'Folk eighths', perBeat: 2, beats: 4, steps: p('D-DUDUDU') },
  { id: 'ballad', name: 'Ballad (long, then D U)', perBeat: 2, beats: 4, steps: p('D---D-DU') },
  { id: 'offbeat', name: 'Off-beat chops', perBeat: 2, beats: 4, steps: p('-U-U-U-U') },
  { id: 'travis', name: 'Fingerpicking (Travis)', perBeat: 2, beats: 4, steps: p('DUDUDUDU'), fingers: true },
  { id: 'waltz', name: 'Waltz (D D U D U)', perBeat: 2, beats: 3, steps: p('D-DUDU') },
  { id: 'downs3', name: 'Down strums (3/4)', perBeat: 2, beats: 3, steps: p('D-D-D-') },
  { id: 'travis3', name: 'Fingerpicking (3/4)', perBeat: 2, beats: 3, steps: p('DUDUDU'), fingers: true },
];

export function patternsFor(beats: number): StrumPattern[] {
  const fit = STRUM_PATTERNS.filter((x) => x.beats === beats);
  if (fit.length) return fit;
  // any other metre: down strums on every beat, eighth picking
  return [
    { id: `downs${beats}`, name: `Down strums (${beats}/4)`, perBeat: 2, beats, steps: Array.from({ length: beats * 2 }, (_, i) => (i % 2 ? '-' : 'D')) },
    { id: `travis${beats}`, name: `Fingerpicking (${beats}/4)`, perBeat: 2, beats, steps: Array.from({ length: beats * 2 }, (_, i) => (i % 2 ? 'U' : 'D')), fingers: true },
  ];
}

export const patternById = (id: string, beats: number) => patternsFor(beats).find((x) => x.id === id) ?? patternsFor(beats)[0];

/**
 * One bar of rhythm guitar from a chord shape: a down strum plays the strings low → high (a fast
 * roll), an up strum the top four high → low; fingerpicking alternates the bass strings with the
 * thumb and picks the top strings with the fingers.
 */
export function strumBar(shape: ChordShape, pattern: StrumPattern, barTick: number, beatTicks: number, energy = 0.6, seed = 0): TabNote[] {
  const strings = shape.frets.map((f, s) => ({ s, f })).filter((x) => x.f >= 0);
  const stepT = beatTicks / pattern.perBeat;
  const out: TabNote[] = [];
  const v = (base: number, k: number) => Math.max(1, Math.min(127, Math.round(base + energy * 26 + (((seed + k * 7) % 5) - 2))));
  const note = (tick: number, dur: number, x: { s: number; f: number }, vel: number) => out.push({ tick, dur, pitch: TUNING[x.s] + x.f, velocity: vel, string: x.s, fret: x.f });
  if (pattern.fingers) {
    const bass = strings.slice(0, 2);
    const top = strings.slice(-3);
    pattern.steps.forEach((st, i) => {
      const t = barTick + i * stepT;
      if (i % 2 === 0) note(t, stepT * 2 - 10, bass[(i / 2) % bass.length], v(58, i));
      else note(t, stepT - 10, top[((i - 1) / 2) % top.length], v(48, i));
    });
    return out;
  }
  pattern.steps.forEach((st, i) => {
    if (st === '-') return;
    // ring until the next stroke
    let next = i + 1;
    while (next < pattern.steps.length && pattern.steps[next] === '-') next++;
    const dur = (next - i) * stepT - 20;
    const t = barTick + i * stepT;
    const hit = st === 'D' ? strings : [...strings].reverse().slice(0, 4);
    hit.forEach((x, k) => note(t + k * 10, dur - k * 10, x, v(st === 'D' ? 64 : 52, i + k)));
  });
  return out;
}

// ------------------------------------------------------------------ text tab

export interface TabBar {
  bar: number;
  tick: number;
  beats: number;
  chord?: string;
  strum?: StrumStep[];
}

/**
 * Plain-text tablature (high e on top), `barsPerLine` bars to a row, sixteenth-note columns.
 * Chord names above, strum arrows (D / U) below.
 */
export function asciiTab(notes: TabNote[], bars: TabBar[], beatTicks: number, opts: { barsPerLine?: number; perBeat?: number } = {}): string {
  const perLine = opts.barsPerLine ?? 4;
  const perBeat = opts.perBeat ?? 4;
  const stepT = beatTicks / perBeat;
  const W = 3;
  const lines: string[] = [];
  for (let i = 0; i < bars.length; i += perLine) {
    const row = bars.slice(i, i + perLine);
    const strings = [5, 4, 3, 2, 1, 0].map((s) => `${STRING_NAMES[s]}|`);
    let head = '  ';
    let foot = '  ';
    for (const b of row) {
      const steps = b.beats * perBeat;
      const cells = [0, 1, 2, 3, 4, 5].map(() => new Array<string>(steps).fill('-'.repeat(W)));
      for (const n of notes) {
        if (n.tick < b.tick || n.tick >= b.tick + b.beats * beatTicks) continue;
        const k = Math.min(steps - 1, Math.round((n.tick - b.tick) / stepT));
        cells[n.string][k] = String(n.fret).padEnd(W, '-');
      }
      [5, 4, 3, 2, 1, 0].forEach((s, r) => (strings[r] += cells[s].join('') + '|'));
      head += (b.chord ?? '').padEnd(steps * W + 1, ' ');
      const arrows = new Array<string>(steps).fill(' '.repeat(W));
      b.strum?.forEach((st, k) => {
        const at = Math.round((k * perBeat) / Math.max(1, b.strum!.length / b.beats));
        if (st !== '-' && at < steps) arrows[at] = st.padEnd(W, ' ');
      });
      foot += arrows.join('') + ' ';
    }
    lines.push(head.trimEnd(), ...strings, ...(row.some((b) => b.strum) ? [foot.trimEnd()] : []), '');
  }
  return lines.join('\n');
}

/** "x32010" style text for a shape (frets above 9 in brackets) */
export function shapeText(s: ChordShape): string {
  return s.frets.map((f) => (f < 0 ? 'x' : f > 9 ? `(${f})` : String(f))).join('');
}

export const shapeName = (c: CompChord, k?: KeyInfo) => chordLabel(c, k);
