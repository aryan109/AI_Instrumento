/**
 * Arrangement suggestions (plan C6.3): from the song's chords per bar, its sections and its metre,
 * style-based pattern generators write guitar (strum / fingerstyle / power chords), keys arpeggio,
 * bass and drum parts. Everything is in ticks on the song's own bar grid (ARRANGE_PPQ per beat,
 * bar 1 at tick 0), labelled `generated`, deterministic for a seed, and meant as a starting point
 * the learner edits — a suggestion, never presented as "the" arrangement (§7.2).
 */
import type { ChordValue } from './analysis-review';
import { tickClock, LYRIC_PPQ } from './lyrics';
import { writeMultiTrackSmf, type TickTrack } from './smf-writer';

export const ARRANGE_PPQ = 480;

export type ArrangeStyle = 'ballad' | 'pop' | 'fingerstyle' | 'rock';
export type PartKind = 'guitar' | 'keys' | 'bass' | 'drums';

export const ARRANGE_STYLES: Record<ArrangeStyle, { label: string; parts: PartKind[]; bpmHint: string }> = {
  ballad: { label: 'Ballad', parts: ['keys', 'guitar', 'bass', 'drums'], bpmHint: 'slow, soft' },
  pop: { label: 'Pop', parts: ['guitar', 'keys', 'bass', 'drums'], bpmHint: 'steady eighths' },
  fingerstyle: { label: 'Fingerstyle', parts: ['guitar', 'bass'], bpmHint: 'solo guitar, Travis picking' },
  rock: { label: 'Rock', parts: ['guitar', 'bass', 'drums'], bpmHint: 'power chords, backbeat' },
};

/** playable ranges (MIDI pitch) per instrument; generated notes always stay inside */
export const RANGES: Record<Exclude<PartKind, 'drums'>, [number, number]> = {
  guitar: [40, 79], // E2 – G5 (open strings to around the 15th fret)
  keys: [48, 84], // C3 – C6
  bass: [28, 55], // E1 – G3
};

/** General MIDI drum notes used */
export const GM_DRUMS = { kick: 36, rim: 37, snare: 38, hatClosed: 42, hatOpen: 46, crash: 49, ride: 51, tomLow: 45, tomHigh: 48 } as const;

const PROGRAMS: Record<PartKind, number> = { guitar: 25, keys: 0, bass: 33, drums: 0 }; // steel guitar, piano, finger bass
const CHANNELS: Record<PartKind, number> = { guitar: 2, keys: 3, bass: 4, drums: 9 };

export interface ArrNote {
  tick: number;
  dur: number;
  pitch: number;
  velocity: number;
}

export interface GeneratedPart {
  id: string;
  kind: PartKind;
  name: string;
  program: number;
  channel: number;
  provenance: 'generated';
  style: ArrangeStyle;
  notes: ArrNote[];
}

export interface ArrangeInput {
  /** chord per bar (bar 1 = first bar of the file); null = no chord (rest) */
  bars: { bar: number; chord: ChordValue | null }[];
  meter: [number, number];
  sections?: { label: string; startBar: number; endBar: number }[];
  style: ArrangeStyle;
  seed: number;
  parts?: PartKind[];
}

// ------------------------------------------------------------------ helpers

/** mulberry32: small, fast, deterministic */
function rng(seed: number) {
  let a = seed >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const INTERVALS: Record<ChordValue['quality'], number[]> = { maj: [0, 4, 7], min: [0, 3, 7], dim: [0, 3, 6] };

/** lowest pitch ≥ lo with this pitch class */
const atOrAbove = (pc: number, lo: number) => lo + ((((pc - lo) % 12) + 12) % 12);
const clampInto = (p: number, [lo, hi]: [number, number]) => {
  let x = p;
  while (x < lo) x += 12;
  while (x > hi) x -= 12;
  return x;
};

/** a guitar-style voicing: root in the low register, then chord tones stacked up to `count` notes */
function voicing(ch: ChordValue, lowRoot: number, count: number, range: [number, number]): number[] {
  const root = atOrAbove(ch.root, lowRoot);
  const tones = INTERVALS[ch.quality];
  const out = [root];
  let k = 1;
  let p = root;
  while (out.length < count) {
    const pc = (ch.root + tones[k % tones.length]) % 12;
    p = atOrAbove(pc, p + 1);
    if (p > range[1]) break;
    out.push(p);
    k++;
  }
  return out.map((x) => clampInto(x, range));
}

interface BarCtx {
  bar: number;
  tick: number;
  beats: number;
  beat: number; // ticks per beat
  chord: ChordValue | null;
  next: ChordValue | null;
  /** 0–1 section intensity (later / repeated sections play louder) */
  energy: number;
  sectionStart: boolean;
  sectionEnd: boolean;
}

function barContexts(input: ArrangeInput): BarCtx[] {
  const [num, den] = input.meter;
  const beat = (ARRANGE_PPQ * 4) / den;
  const sorted = [...input.bars].sort((a, b) => a.bar - b.bar);
  const secs = input.sections ?? [];
  const seen = new Map<string, number>();
  const energyOf = new Map<number, number>();
  const starts = new Set<number>();
  const ends = new Set<number>();
  secs.forEach((s, i) => {
    const n = seen.get(s.label) ?? 0;
    seen.set(s.label, n + 1);
    // the first section is calm, each new label lifts it a little, a repeat lifts it more
    const e = Math.min(1, 0.35 + 0.15 * [...seen.keys()].indexOf(s.label) + 0.15 * n + (i === secs.length - 1 ? 0.1 : 0));
    for (let b = s.startBar; b <= s.endBar; b++) energyOf.set(b, e);
    starts.add(s.startBar);
    ends.add(s.endBar);
  });
  return sorted.map((b, i) => ({
    bar: b.bar,
    tick: (b.bar - 1) * num * beat,
    beats: num,
    beat,
    chord: b.chord,
    next: sorted[i + 1]?.chord ?? null,
    energy: energyOf.get(b.bar) ?? 0.5,
    sectionStart: starts.has(b.bar),
    sectionEnd: ends.has(b.bar),
  }));
}

const vel = (base: number, energy: number, r: () => number, spread = 6) => Math.max(1, Math.min(127, Math.round(base + energy * 24 + (r() - 0.5) * 2 * spread)));

// ------------------------------------------------------------------ generators

type Gen = (bars: BarCtx[], r: () => number) => ArrNote[];

/** strummed guitar: down / up strokes on eighths (a strum is a fast roll, low to high or back) */
const strum: Gen = (bars, r) => {
  const out: ArrNote[] = [];
  // per beat: [down at the beat, up on the "and"]; 1 = play, 0 = skip
  const pattern34 = [1, 0, 1, 1, 1, 1];
  const pattern44 = [1, 0, 1, 1, 0, 1, 1, 1]; // D - D U - U D U
  for (const b of bars) {
    if (!b.chord) continue;
    const v = voicing(b.chord, 40, 6, RANGES.guitar);
    const pat = b.beats === 3 ? pattern34 : b.beats === 4 ? pattern44 : Array.from({ length: b.beats * 2 }, (_, i) => (i % 2 ? 0 : 1));
    pat.forEach((on, i) => {
      if (!on) return;
      const up = i % 2 === 1;
      const t = b.tick + (i * b.beat) / 2;
      const strings = up ? [...v].reverse().slice(0, 4) : v;
      strings.forEach((p, k) => out.push({ tick: t + k * 8, dur: b.beat / 2 - k * 8 - 10, pitch: p, velocity: vel(up ? 58 : 70, b.energy, r) }));
    });
  }
  return out;
};

/** fingerstyle (Travis): thumb alternates root and fifth on the beats, fingers on the off-beats */
const fingerstyle: Gen = (bars, r) => {
  const out: ArrNote[] = [];
  for (const b of bars) {
    if (!b.chord) continue;
    const v = voicing(b.chord, 40, 5, RANGES.guitar);
    const bassA = v[0];
    const bassB = clampInto(atOrAbove((b.chord.root + 7) % 12, 40), [40, 55]);
    const top = v.slice(2);
    for (let i = 0; i < b.beats; i++) {
      const t = b.tick + i * b.beat;
      out.push({ tick: t, dur: b.beat - 20, pitch: i % 2 ? bassB : bassA, velocity: vel(62, b.energy, r) });
      const finger = top[(i + (r() < 0.25 ? 1 : 0)) % top.length];
      out.push({ tick: t + b.beat / 2, dur: b.beat / 2 - 10, pitch: finger, velocity: vel(54, b.energy, r) });
    }
  }
  return out;
};

/** rock: palm-muted power chords (root, fifth, octave) on eighths, open on section starts */
const power: Gen = (bars, r) => {
  const out: ArrNote[] = [];
  for (const b of bars) {
    if (!b.chord) continue;
    const root = clampInto(atOrAbove(b.chord.root, 40), [40, 52]);
    const chord = [root, root + 7, root + 12];
    if (b.sectionStart) chord.forEach((p) => out.push({ tick: b.tick, dur: b.beat * b.beats - 20, pitch: p, velocity: vel(84, b.energy, r) }));
    else
      for (let i = 0; i < b.beats * 2; i++)
        chord.forEach((p) => out.push({ tick: b.tick + (i * b.beat) / 2, dur: b.beat / 2 - 60, pitch: p, velocity: vel(i % 2 ? 62 : 72, b.energy, r) }));
  }
  return out;
};

/** keys: broken-chord arpeggio in eighths (ballad: up and back down) */
const arpeggio: Gen = (bars, r) => {
  const out: ArrNote[] = [];
  for (const b of bars) {
    if (!b.chord) continue;
    const v = voicing(b.chord, 48, 4, RANGES.keys);
    const seq = [...v, ...v.slice(1, -1).reverse()];
    for (let i = 0; i < b.beats * 2; i++) out.push({ tick: b.tick + (i * b.beat) / 2, dur: b.beat / 2 + 40, pitch: seq[i % seq.length], velocity: vel(52, b.energy, r) });
  }
  return out;
};

/** bass: root on the downbeat, root/fifth movement, a walking approach into the next chord */
const bassLine = (busy: boolean): Gen => (bars, r) => {
  const out: ArrNote[] = [];
  for (const b of bars) {
    if (!b.chord) continue;
    const root = clampInto(atOrAbove(b.chord.root, 28), [28, 43]);
    const fifth = clampInto(root + 7, RANGES.bass);
    if (!busy) {
      out.push({ tick: b.tick, dur: b.beat * Math.ceil(b.beats / 2) - 20, pitch: root, velocity: vel(70, b.energy, r) });
      if (b.beats >= 3) out.push({ tick: b.tick + b.beat * Math.ceil(b.beats / 2), dur: b.beat * Math.floor(b.beats / 2) - 20, pitch: fifth, velocity: vel(64, b.energy, r) });
      continue;
    }
    for (let i = 0; i < b.beats * 2; i++) {
      let p = i === b.beats * 2 - 1 && b.next ? clampInto(atOrAbove(b.next.root, 28) - 1, RANGES.bass) : i === b.beats ? fifth : root;
      p = Math.max(RANGES.bass[0], Math.min(RANGES.bass[1], p));
      out.push({ tick: b.tick + (i * b.beat) / 2, dur: b.beat / 2 - 30, pitch: p, velocity: vel(i % 2 ? 66 : 76, b.energy, r) });
    }
  }
  return out;
};

/** drums on the bar grid: kick, backbeat, hats; crash on section starts, a fill before a new section */
const drums = (style: ArrangeStyle): Gen => (bars, r) => {
  const out: ArrNote[] = [];
  const hit = (tick: number, pitch: number, v: number) => out.push({ tick, dur: ARRANGE_PPQ / 8, pitch, velocity: Math.max(1, Math.min(127, Math.round(v))) });
  for (const b of bars) {
    const e = b.energy;
    const snare = style === 'ballad' ? GM_DRUMS.rim : GM_DRUMS.snare;
    const hat = style === 'rock' && e > 0.6 ? GM_DRUMS.ride : GM_DRUMS.hatClosed;
    const eighths = style !== 'ballad';
    for (let i = 0; i < b.beats; i++) {
      const t = b.tick + i * b.beat;
      if (b.sectionEnd && i === b.beats - 1 && style !== 'ballad') {
        // fill: four sixteenths down the toms into the next section
        [GM_DRUMS.snare, GM_DRUMS.tomHigh, GM_DRUMS.tomLow, GM_DRUMS.tomLow].forEach((p, k) => hit(t + (k * b.beat) / 4, p, 70 + k * 6 + e * 20));
        continue;
      }
      // kick on 1 (and 3 in 4/4), snare / rim on the backbeat (2 and 4; 3 in 3/4 waltz feel)
      const kick = i === 0 || (b.beats === 4 && i === 2) || (style === 'rock' && b.beats === 4 && i === 2);
      const back = b.beats === 3 ? i === 2 : i % 2 === 1;
      if (kick) hit(t, GM_DRUMS.kick, 84 + e * 24);
      if (back) hit(t, snare, (style === 'ballad' ? 58 : 80) + e * 22);
      hit(t, hat, 54 + e * 20 + (r() - 0.5) * 8);
      if (eighths) hit(t + b.beat / 2, hat, 42 + e * 16 + (r() - 0.5) * 8);
      if (style === 'rock' && i === b.beats - 1 && b.beats === 4) hit(t + b.beat / 2, GM_DRUMS.kick, 70 + e * 20);
    }
    if (b.sectionStart && style !== 'ballad') hit(b.tick, GM_DRUMS.crash, 90 + e * 20);
  }
  return out;
};

function generatorFor(style: ArrangeStyle, kind: PartKind): Gen | null {
  if (kind === 'drums') return style === 'fingerstyle' ? null : drums(style);
  if (kind === 'bass') return bassLine(style === 'pop' || style === 'rock');
  if (kind === 'keys') return style === 'rock' || style === 'fingerstyle' ? null : arpeggio;
  return style === 'fingerstyle' || style === 'ballad' ? fingerstyle : style === 'rock' ? power : strum;
}

const NAMES: Record<PartKind, string> = { guitar: 'Guitar', keys: 'Keys', bass: 'Bass', drums: 'Drums' };

export function arrange(input: ArrangeInput): GeneratedPart[] {
  const bars = barContexts(input);
  const kinds = input.parts ?? ARRANGE_STYLES[input.style].parts;
  const out: GeneratedPart[] = [];
  kinds.forEach((kind, i) => {
    const gen = generatorFor(input.style, kind);
    if (!gen) return;
    // one stream per part, so editing one part's settings does not change the others
    const r = rng(input.seed * 31 + i * 7919 + kind.length);
    const notes = gen(bars, r)
      .filter((n) => n.dur > 0)
      .sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
    out.push({
      id: `${input.style}-${kind}`,
      kind,
      name: `Suggestion: ${NAMES[kind]} (${ARRANGE_STYLES[input.style].label})`,
      program: PROGRAMS[kind],
      channel: CHANNELS[kind],
      provenance: 'generated',
      style: input.style,
      notes,
    });
  });
  return out;
}

// ------------------------------------------------------------------ edits on a generated part

export function transposePart(p: GeneratedPart, semitones: number): GeneratedPart {
  if (p.kind === 'drums') return p;
  const range = RANGES[p.kind];
  const moved = p.notes.map((n) => n.pitch + semitones);
  if (moved.some((x) => x < range[0] || x > range[1])) return p; // never leave the instrument's range
  return { ...p, notes: p.notes.map((n, i) => ({ ...n, pitch: moved[i] })) };
}

export function scaleVelocity(p: GeneratedPart, factor: number): GeneratedPart {
  return { ...p, notes: p.notes.map((n) => ({ ...n, velocity: Math.max(1, Math.min(127, Math.round(n.velocity * factor))) })) };
}

// ------------------------------------------------------------------ MIDI export


interface TimelineLike {
  beats: { t: number; bar: number; beat: number }[];
  meta: { bpm: number; timeSig: number[]; title: string };
  notes: { pitch: number; start: number; end: number; velocity: number }[];
}

/** the timeline's tempo map in ARRANGE_PPQ ticks (a change only where the tempo really moves) */
export function tempoMap(tl: TimelineLike): { tick: number; usPerBeat: number }[] {
  const ts = tl.beats.map((b) => b.t);
  const num = tl.meta.timeSig[0] || 4;
  const b0 = tl.beats[0];
  const offset = b0 ? (b0.bar - 1) * num + (b0.beat - 1) : 0;
  const scale = ARRANGE_PPQ / LYRIC_PPQ;
  const out: { tick: number; usPerBeat: number }[] = [];
  const spb0 = ts.length > 1 ? ts[1] - ts[0] : 60 / (tl.meta.bpm || 120);
  out.push({ tick: 0, usPerBeat: spb0 * 1e6 });
  for (let i = 0; i + 1 < ts.length; i++) {
    const us = (ts[i + 1] - ts[i]) * 1e6;
    if (Math.abs(us - out[out.length - 1].usPerBeat) / us > 0.005) out.push({ tick: Math.round((offset + i) * ARRANGE_PPQ * scale), usPerBeat: us });
  }
  return out;
}

/**
 * A multi-track MIDI file: the song's own melody (optional) plus the generated parts, on the song's
 * tempo map, so it opens in any DAW in time with the original and re-imports here as a song.
 */
export function exportArrangement(tl: TimelineLike, parts: GeneratedPart[], opts: { includeMelody?: boolean } = {}): Uint8Array {
  const clock = tickClock(tl);
  const tracks: TickTrack[] = [];
  if (opts.includeMelody !== false)
    tracks.push({
      name: 'Melody',
      channel: 0,
      program: 0,
      notes: tl.notes.map((n) => {
        const tick = clock.toTick(n.start);
        return { tick, dur: Math.max(1, clock.toTick(n.end) - tick), pitch: n.pitch, velocity: n.velocity };
      }),
    });
  for (const p of parts) tracks.push({ name: p.name, channel: p.channel, program: p.kind === 'drums' ? null : p.program, notes: p.notes });
  const [num, den] = tl.meta.timeSig;
  return writeMultiTrackSmf({ ppq: ARRANGE_PPQ, tempos: tempoMap(tl), timeSig: [num || 4, den || 4], title: tl.meta.title, tracks });
}
