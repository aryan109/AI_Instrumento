/**
 * Guitar and drum views for the learning and performance modes (Canvas 2D). Like the piano
 * engine, a frame is a pure function of song time `t` (plus the live overlay), so seeking is free
 * and the same frame always draws the same picture.
 *
 *   guitar: a tab highway — six string lanes (high e on top, as in tab), notes slide left to the
 *           "now" line carrying their fret number — over a fretboard that lights the frets to hold
 *   drums:  a lane per kit piece, notes fall to the hit line (the kick is a bar across the lanes),
 *           over a top-down drum kit whose pads flash when they are due and when you hit them
 *
 * Layout adapts to any size: in portrait the highway takes more height, and the fretboard / kit
 * always fits the full width.
 */
import type { LiveOverlay } from './engine';
import { drawKit, type KitHit } from './drum-kit';

export interface GuitarViewNote {
  id: number;
  start: number;
  end: number;
  pitch: number;
  velocity: number;
  /** 0 = low E … 5 = high e */
  string: number;
  fret: number;
  /** pitch bends while it sounds (song seconds, semitones): drawn as in tab, "7b9" */
  bends?: { t: number; semitones: number }[];
}

/** how far a note is bent at song time t (semitones) */
export function bendAt(n: Pick<GuitarViewNote, 'bends'>, t: number): number {
  let v = 0;
  for (const b of n.bends ?? []) if (b.t <= t) v = b.semitones;
  return v;
}

/** the note's text in tab: "7", "7b9" (bent up to fret 9's pitch), "7\\5" (slid / bent down) */
export function tabLabel(n: Pick<GuitarViewNote, 'fret' | 'bends'>): string {
  const vals = (n.bends ?? []).map((b) => b.semitones);
  if (!vals.length) return String(n.fret);
  const up = Math.max(0, ...vals);
  const down = Math.min(0, ...vals);
  if (up >= Math.abs(down) && up >= 0.4) return `${n.fret}b${n.fret + Math.round(up)}`;
  if (down <= -0.4) return `${n.fret}\\${Math.max(0, n.fret + Math.round(down))}`;
  return String(n.fret);
}

export interface DrumViewNote {
  id: number;
  start: number;
  pitch: number;
  velocity: number;
  lane: DrumLane;
}

export type DrumLane = 'crash' | 'ride' | 'hatOpen' | 'hatClosed' | 'hatPedal' | 'snare' | 'rim' | 'tomHigh' | 'tomMid' | 'tomLow' | 'kick';

export interface InstrumentViewOptions {
  /** seconds of music visible ahead of now */
  lookahead?: number;
  reducedMotion?: boolean;
  /** notes judged so far (id → state), drawn as on the piano */
  noteStates?: ReadonlyMap<number, string>;
  title?: string;
  /** the song's beats (1-based beat in the bar): beat lines, strum direction and the drum count grid */
  beats?: { t: number; bar: number; beat: number }[];
}

const STRING_COLORS = ['#e25563', '#eb892d', '#e8c25a', '#2fb97c', '#1c8fbe', '#9a6fe0'];
const STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];
// design system v2: obsidian stage, metallic gold, warm ivory, amber finger badges
const BG = '#050507';
const GOLD = '#cd9753';
const AMBER = '#eb892d';
const IVORY = '#f6e7cf';
const TEXT = 'rgba(246,231,207,0.85)';
const MUTED = 'rgba(246,231,207,0.45)';
const OK = '#2fb97c';
const BAD = '#e25563';
const isRight = (s: string | undefined) => s === 'correct' || s === 'early' || s === 'late';

/** the stage backdrop: obsidian with a warm gold glow from above */
function stage(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, 0, 0, w / 2, 0, Math.max(w, h) * 0.8);
  g.addColorStop(0, 'rgba(205,151,83,0.10)');
  g.addColorStop(0.5, 'rgba(112,68,180,0.04)');
  g.addColorStop(1, 'rgba(5,5,7,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
};

/** first index with start ≥ t - back (notes sorted by start) */
function from<T extends { start: number }>(notes: T[], t: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (notes[m].start < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

// ------------------------------------------------------------------ guitar

const PC_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const CHORD_SHAPES: [string, number[]][] = [
  ['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['m7', [0, 3, 7, 10]], ['maj7', [0, 4, 7, 11]],
  ['sus2', [0, 2, 7]], ['sus4', [0, 5, 7]], ['dim', [0, 3, 6]], ['aug', [0, 4, 8]], ['6', [0, 4, 7, 9]], ['m6', [0, 3, 7, 9]], ['5', [0, 7]],
];

/** the chord a set of pitches spells ("G", "Am", "D7", "E5"), or null; the bass note is preferred as the root */
export function chordNameOf(pitches: number[]): string | null {
  if (pitches.length < 2) return null;
  const pcs = [...new Set(pitches.map((p) => ((p % 12) + 12) % 12))];
  const bass = ((Math.min(...pitches) % 12) + 12) % 12;
  const roots = [bass, ...pcs.filter((p) => p !== bass)];
  for (const root of roots)
    for (const [suffix, iv] of CHORD_SHAPES) {
      const want = new Set(iv.map((i) => (root + i) % 12));
      if (want.size === pcs.length && pcs.every((p) => want.has(p))) return PC_NAMES[root] + suffix + (root === bass ? '' : `/${PC_NAMES[bass]}`);
    }
  return null;
}

export interface ChordGroup {
  start: number;
  end: number;
  ids: number[];
  name: string | null;
  /** down on the beat, up between beats (the usual strumming rule) */
  strum: 'down' | 'up';
}

/** notes struck together (3 or more strings within 40 ms) are a chord, strummed down on the beat and up off it */
export function chordGroups(notes: GuitarViewNote[], beats?: { t: number }[]): ChordGroup[] {
  const out: ChordGroup[] = [];
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].start - sorted[i].start < 0.04) j++;
    const g = sorted.slice(i, j);
    if (new Set(g.map((n) => n.string)).size >= 3) {
      const start = g[0].start;
      let strum: 'down' | 'up' = 'down';
      if (beats && beats.length > 1) {
        const k = from(beats.map((b) => ({ start: b.t })), start + 1e-6) - 1;
        if (k >= 0 && k + 1 < beats.length) {
          const frac = (start - beats[k].t) / Math.max(1e-6, beats[k + 1].t - beats[k].t);
          strum = frac > 0.2 && frac < 0.8 ? 'up' : 'down';
        }
      }
      out.push({ start, end: Math.max(...g.map((n) => n.end)), ids: g.map((n) => n.id), name: chordNameOf(g.map((n) => n.pitch)), strum });
    }
    i = j;
  }
  return out;
}

/**
 * Left-hand fingers for each note (1 = index … 4 = little, 0 = open string): the hand keeps one
 * finger per fret from its index-finger fret and moves only when a note is out of reach.
 */
export function guitarFingers(notes: GuitarViewNote[]): Map<number, number> {
  const out = new Map<number, number>();
  const sorted = [...notes].sort((a, b) => a.start - b.start);
  let pos = 1;
  let first = true;
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].start - sorted[i].start < 0.04) j++;
    const g = sorted.slice(i, j);
    const fretted = g.map((n) => n.fret).filter((f) => f > 0);
    if (fretted.length) {
      const lo = Math.min(...fretted);
      const hi = Math.max(...fretted);
      if (first) pos = hi <= 4 ? 1 : lo;
      first = false;
      // moving up: the index finger to the lowest fret; moving down: the little finger to the highest
      if (hi > pos + 3) pos = lo;
      else if (lo < pos) pos = hi - lo <= 3 ? Math.max(1, hi - 3) : lo;
    }
    for (const n of g) out.set(n.id, n.fret <= 0 ? 0 : Math.max(1, Math.min(4, n.fret - pos + 1)));
    i = j;
  }
  return out;
}

export interface GuitarLayout {
  highway: { x: number; y: number; w: number; h: number };
  board: { x: number; y: number; w: number; h: number };
  /** the chord-shape panel (only when the song has chords) */
  panel: { x: number; y: number; w: number; h: number } | null;
  nowX: number;
  frets: number;
}

export function guitarLayout(w: number, h: number, maxFret: number, chords = false): GuitarLayout {
  const portrait = h > w;
  const pad = Math.max(8, Math.min(w, h) * 0.03);
  const boardH = Math.min(h * (portrait ? 0.3 : 0.36), (w - 2 * pad) * 0.22);
  const top = { x: pad, y: pad, w: w - 2 * pad, h: h - boardH - 3 * pad };
  let panel: GuitarLayout['panel'] = null;
  let highway = top;
  if (chords) {
    const pw = Math.max(70, Math.min(top.h * 0.62, top.w * 0.22));
    panel = { x: top.x + top.w - pw, y: top.y, w: pw, h: top.h };
    highway = { ...top, w: top.w - pw - pad };
  }
  const board = { x: pad, y: h - pad - boardH, w: w - 2 * pad, h: boardH };
  return { highway, board, panel, nowX: highway.x + highway.w * (portrait ? 0.16 : 0.12), frets: Math.max(12, Math.min(24, maxFret + 2)) };
}

/** x of a fret's middle on the board (fret 0 = the nut area); frets narrow toward the body */
export function fretX(board: GuitarLayout['board'], fret: number, frets: number): number {
  const nut = board.w * 0.06;
  const scale = (k: number) => 1 - Math.pow(2, -k / 12);
  const total = scale(frets);
  const xAt = (k: number) => board.x + nut + ((board.w - nut) * scale(k)) / total;
  if (fret <= 0) return board.x + nut * 0.5;
  return (xAt(fret - 1) + xAt(fret)) / 2;
}

/** what the guitar view needs besides the notes, worked out once per song */
export interface GuitarExtras {
  fingers: Map<number, number>;
  chords: ChordGroup[];
}
const extrasCache = new WeakMap<GuitarViewNote[], GuitarExtras>();
export function guitarExtras(notes: GuitarViewNote[], beats?: { t: number }[]): GuitarExtras {
  let e = extrasCache.get(notes);
  if (!e) {
    e = { fingers: guitarFingers(notes), chords: chordGroups(notes, beats) };
    extrasCache.set(notes, e);
  }
  return e;
}

function badge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, text: string) {
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#09080a';
  ctx.font = `700 ${Math.round(r * 1.3)}px system-ui, sans-serif`;
  ctx.fillText(text, x, y + 0.5);
}

/** a chord box as in a songbook: low E on the left, the nut on top, dots with the finger on each */
function chordBox(ctx: CanvasRenderingContext2D, box: { x: number; y: number; w: number; h: number }, name: string, strum: 'down' | 'up', notes: GuitarViewNote[], fingers: Map<number, number>, soonK: number) {
  ctx.save();
  ctx.fillStyle = 'rgba(20,18,23,0.92)';
  ctx.strokeStyle = 'rgba(205,151,83,0.34)';
  ctx.lineWidth = 1;
  roundRect(ctx, box.x, box.y, box.w, box.h, 12);
  ctx.fill();
  ctx.stroke();
  const pad = box.w * 0.16;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = GOLD;
  ctx.font = `700 ${Math.round(box.w * 0.2)}px Outfit, system-ui, sans-serif`;
  ctx.fillText(`${name} ${strum === 'down' ? '↓' : '↑'}`, box.x + box.w / 2, box.y + box.w * 0.17);
  const gx = box.x + pad;
  const gw = box.w - 2 * pad;
  const gy = box.y + box.w * 0.42;
  const gh = Math.min(box.h - (gy - box.y) - pad * 0.8, gw * 1.25);
  const fretted = notes.map((n) => n.fret).filter((f) => f > 0);
  const base = fretted.length && Math.max(...fretted) > 4 ? Math.min(...fretted) : 1;
  const sx = (s: number) => gx + (s * gw) / 5;
  const fy = (k: number) => gy + (k * gh) / 4;
  ctx.strokeStyle = 'rgba(246,231,207,0.5)';
  for (let s = 0; s < 6; s++) {
    ctx.lineWidth = 1 + (5 - s) * 0.25;
    ctx.beginPath();
    ctx.moveTo(sx(s), fy(0));
    ctx.lineTo(sx(s), fy(4));
    ctx.stroke();
  }
  for (let k = 0; k <= 4; k++) {
    ctx.lineWidth = k === 0 && base === 1 ? 4 : 1;
    ctx.strokeStyle = k === 0 && base === 1 ? IVORY : 'rgba(246,231,207,0.35)';
    ctx.beginPath();
    ctx.moveTo(sx(0), fy(k));
    ctx.lineTo(sx(5), fy(k));
    ctx.stroke();
  }
  ctx.font = `${Math.round(gw * 0.12)}px system-ui, sans-serif`;
  if (base > 1) {
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'right';
    ctx.fillText(`${base}fr`, gx - 4, fy(0.5));
    ctx.textAlign = 'center';
  }
  const r = Math.min(gw / 12, gh / 10);
  for (let s = 0; s < 6; s++) {
    const n = notes.find((m) => m.string === s);
    if (!n) {
      ctx.fillStyle = MUTED;
      ctx.fillText('×', sx(s), fy(0) - r * 1.6);
    } else if (n.fret === 0) {
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx(s), fy(0) - r * 1.6, r * 0.7, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const k = n.fret - base + 0.5;
      ctx.globalAlpha = 0.55 + 0.45 * soonK;
      badge(ctx, sx(s), fy(Math.min(3.5, k)), r, String(fingers.get(n.id) ?? ''));
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

export function renderGuitar(ctx: CanvasRenderingContext2D, w: number, h: number, notes: GuitarViewNote[], t: number, live: LiveOverlay | null, opts: InstrumentViewOptions = {}) {
  const look = opts.lookahead ?? 3;
  const { fingers, chords } = guitarExtras(notes, opts.beats);
  const maxFret = notes.reduce((m, n) => Math.max(m, n.fret), 0);
  const L = guitarLayout(w, h, maxFret, chords.length > 0);
  const { highway: hw, board } = L;
  ctx.save();
  stage(ctx, w, h);
  const laneH = hw.h / 6;
  const laneY = (s: number) => hw.y + (5 - s) * laneH + laneH / 2; // high e on top
  const pxPerSec = (hw.x + hw.w - L.nowX) / look;
  const xOf = (sec: number) => L.nowX + (sec - t) * pxPerSec;

  // lanes: each string a coloured line, thicker for the wound strings
  ctx.font = `600 ${Math.round(Math.min(14, laneH * 0.45))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let s = 0; s < 6; s++) {
    const y = laneY(s);
    ctx.strokeStyle = STRING_COLORS[s];
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 1 + (5 - s) * 0.35;
    ctx.beginPath();
    ctx.moveTo(hw.x + 18, y);
    ctx.lineTo(hw.x + hw.w, y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = STRING_COLORS[s];
    ctx.fillText(STRING_NAMES[s], hw.x + 8, y);
  }
  // beat lines: the pulse the notes ride on (bar lines in gold)
  if (opts.beats) {
    for (let i = from(opts.beats.map((b) => ({ start: b.t })), t - look * 0.2); i < opts.beats.length; i++) {
      const b = opts.beats[i];
      const x = xOf(b.t);
      if (x > hw.x + hw.w) break;
      if (x < hw.x + 18) continue;
      ctx.strokeStyle = b.beat === 1 ? 'rgba(205,151,83,0.35)' : 'rgba(246,231,207,0.07)';
      ctx.lineWidth = b.beat === 1 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, hw.y);
      ctx.lineTo(x, hw.y + hw.h);
      ctx.stroke();
    }
  }
  // now line
  ctx.strokeStyle = 'rgba(246,231,207,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(L.nowX, hw.y);
  ctx.lineTo(L.nowX, hw.y + hw.h);
  ctx.stroke();

  const noteH = Math.max(10, laneH * 0.72);
  // chords: a gold bracket behind the notes struck together, the chord's name and strum above
  const inChord = new Set<number>();
  for (const c of chords) for (const id of c.ids) inChord.add(id);
  const byId = new Map(notes.map((n) => [n.id, n]));
  let lastLabelEnd = -Infinity;
  for (let ci = from(chords, t - 1); ci < chords.length; ci++) {
    const c = chords[ci];
    if (c.start > t + look) break;
    const x = xOf(c.start);
    const ss = c.ids.map((id) => byId.get(id)!.string);
    const yTop = laneY(Math.max(...ss)) - noteH * 0.75;
    const yBot = laneY(Math.min(...ss)) + noteH * 0.75;
    ctx.globalAlpha = c.end < t ? 0.3 : 1;
    ctx.fillStyle = 'rgba(205,151,83,0.12)';
    ctx.strokeStyle = 'rgba(205,151,83,0.55)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, x - noteH * 0.75, yTop, noteH * 1.5, yBot - yTop, noteH * 0.5);
    ctx.fill();
    ctx.stroke();
    // the name only when the chord changes (and there is room); every strum gets its arrow
    const prev = ci > 0 ? chords[ci - 1] : null;
    const named = c.name && (!prev || prev.name !== c.name || c.start - prev.start > 2);
    const labelY = Math.max(hw.y + noteH * 0.3, yTop - noteH * 0.45);
    ctx.fillStyle = GOLD;
    ctx.font = `700 ${Math.round(Math.max(11, noteH * (named ? 0.6 : 0.5)))}px Outfit, system-ui, sans-serif`;
    const text = named ? `${c.name} ${c.strum === 'down' ? '↓' : '↑'}` : c.strum === 'down' ? '↓' : '↑';
    const tw = ctx.measureText(text)?.width ?? text.length * noteH * 0.4;
    if (named && x - tw / 2 < lastLabelEnd + 4) ctx.fillText(c.strum === 'down' ? '↓' : '↑', x, labelY);
    else {
      ctx.fillText(text, x, labelY);
      if (named) lastLabelEnd = x + tw / 2;
    }
    ctx.globalAlpha = 1;
  }

  // notes on the highway: the fret on the note, the finger in an amber badge; green when played right
  const i0 = from(notes, t - 8);
  const active: GuitarViewNote[] = [];
  const soon: GuitarViewNote[] = [];
  for (let i = i0; i < notes.length; i++) {
    const n = notes[i];
    if (n.start > t + look) break;
    if (n.end < t - 0.6) continue;
    const x0 = xOf(n.start);
    const x1 = Math.max(x0 + noteH, xOf(n.end));
    const y = laneY(n.string);
    const playing = n.start <= t && n.end > t;
    if (playing) active.push(n);
    else if (n.start > t && n.start - t < 0.7) soon.push(n);
    const state = opts.noteStates?.get(n.id);
    const past = n.end <= t;
    ctx.globalAlpha = past && !isRight(state) ? 0.3 : 1;
    const color = state === 'missed' || state === 'wrong' ? BAD : isRight(state) ? OK : STRING_COLORS[n.string];
    // the tail (how long it rings) thin, the head where it is struck
    ctx.fillStyle = color;
    ctx.globalAlpha *= 0.45;
    roundRect(ctx, x0, y - noteH * 0.16, x1 - x0, noteH * 0.32, noteH * 0.16);
    ctx.fill();
    ctx.globalAlpha = past && !isRight(state) ? 0.3 : 1;
    const gloss = ctx.createLinearGradient(0, y - noteH / 2, 0, y + noteH / 2);
    gloss.addColorStop(0, '#ffffff');
    gloss.addColorStop(0.3, color);
    gloss.addColorStop(1, color);
    ctx.fillStyle = gloss;
    const label = tabLabel(n);
    const headW = Math.max(noteH, noteH * 0.42 * label.length + noteH * 0.3);
    roundRect(ctx, x0 - noteH / 2, y - noteH / 2, headW, noteH, noteH / 2);
    ctx.fill();
    if (playing && !opts.reducedMotion) {
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = '#09080a';
    ctx.font = `bold ${Math.round(noteH * 0.62)}px system-ui, sans-serif`;
    if (label.length > 2) {
      ctx.textAlign = 'left';
      ctx.fillText(label, x0 - noteH * 0.35, y + 1);
      ctx.textAlign = 'center';
    } else ctx.fillText(label, x0, y + 1);
    const f = fingers.get(n.id) ?? 0;
    if (f > 0 && !inChord.has(n.id) && !past) badge(ctx, x0 + noteH * 0.42, y - noteH * 0.42, noteH * 0.24, String(f));
    if (n.bends?.length) {
      // the bend's shape over the note, like the curve in tab
      ctx.strokeStyle = IVORY;
      ctx.lineWidth = 2;
      ctx.beginPath();
      let first = true;
      for (const b of [{ t: n.start, semitones: bendAt(n, n.start) }, ...n.bends, { t: n.end, semitones: bendAt(n, n.end) }]) {
        const bx = Math.max(x0, Math.min(x1, xOf(b.t)));
        const by = y - noteH / 2 - 3 - Math.max(-1, Math.min(2, b.semitones)) * noteH * 0.35;
        if (first) ctx.moveTo(bx, by);
        else ctx.lineTo(bx, by);
        first = false;
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // the bouncing ball: hops along the now line from one note (or chord) to the next, landing as it is due
  const onsets: { t: number; y: number }[] = [];
  for (let i = from(notes, t - 4); i < notes.length && notes[i].start < t + 4; ) {
    let j = i + 1;
    while (j < notes.length && notes[j].start - notes[i].start < 0.04) j++;
    const ys = notes.slice(i, j).map((n) => laneY(n.string));
    onsets.push({ t: notes[i].start, y: (Math.min(...ys) + Math.max(...ys)) / 2 });
    i = j;
  }
  const nextI = onsets.findIndex((o) => o.t > t);
  if (onsets.length) {
    const next = nextI >= 0 ? onsets[nextI] : null;
    const prev = nextI > 0 ? onsets[nextI - 1] : nextI < 0 ? onsets[onsets.length - 1] : null;
    const br = Math.max(5, laneH * 0.22);
    let by: number;
    if (opts.reducedMotion || !next || !prev || next.t - prev.t > 2.5) by = (next ?? prev)!.y;
    else {
      const p = (t - prev.t) / (next.t - prev.t);
      const hop = Math.min(laneH * 2.2, (next.t - prev.t) * laneH * 4);
      by = Math.max(hw.y + br, prev.y + (next.y - prev.y) * p - hop * 4 * p * (1 - p));
    }
    const bx = L.nowX;
    const ball = ctx.createRadialGradient(bx - br * 0.35, by - br * 0.35, br * 0.1, bx, by, br);
    ball.addColorStop(0, '#fff4dc');
    ball.addColorStop(0.45, GOLD);
    ball.addColorStop(1, AMBER);
    ctx.shadowColor = 'rgba(205,151,83,0.8)';
    ctx.shadowBlur = opts.reducedMotion ? 0 : 14;
    ctx.fillStyle = ball;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  // the chord to hold now (or next), as a chord box
  if (L.panel) {
    const ci = from(chords, t + 1e-6);
    const cur = ci > 0 && chords[ci - 1].end > t ? chords[ci - 1] : null;
    const nxt = ci < chords.length && chords[ci].start - t < 3 ? chords[ci] : null;
    const show = cur ?? nxt;
    if (show) {
      const k = cur ? 1 : Math.max(0, 1 - (show.start - t) / 3);
      chordBox(ctx, { x: L.panel.x, y: L.panel.y, w: L.panel.w, h: Math.min(L.panel.h, L.panel.w * 1.6) }, show.name ?? 'Chord', show.strum, show.ids.map((id) => byId.get(id)!), fingers, k);
      if (!cur) {
        ctx.fillStyle = MUTED;
        ctx.font = `${Math.round(L.panel.w * 0.1)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('next', L.panel.x + L.panel.w / 2, L.panel.y + Math.min(L.panel.h, L.panel.w * 1.6) - 10);
      }
    }
  }

  // fretboard: rosewood, pearl inlays, an ivory nut, metal frets and strings
  const wood = ctx.createLinearGradient(0, board.y, 0, board.y + board.h);
  wood.addColorStop(0, '#3a2416');
  wood.addColorStop(0.5, '#2b190f');
  wood.addColorStop(1, '#1f120a');
  ctx.fillStyle = wood;
  roundRect(ctx, board.x, board.y, board.w, board.h, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  for (let k = 1; k < 9; k++) {
    const gy = board.y + (board.h * k) / 9 + Math.sin(k * 7.3) * 2;
    ctx.beginPath();
    ctx.moveTo(board.x + 6, gy);
    ctx.bezierCurveTo(board.x + board.w * 0.3, gy + 2, board.x + board.w * 0.7, gy - 2, board.x + board.w - 6, gy + 1);
    ctx.stroke();
  }
  const sY = (s: number) => board.y + board.h * 0.1 + ((5 - s) * board.h * 0.8) / 5;
  const scale = (k: number) => 1 - Math.pow(2, -k / 12);
  const nut = board.w * 0.06;
  const wireX = (k: number) => board.x + nut + ((board.w - nut) * scale(k)) / scale(L.frets);
  ctx.fillStyle = IVORY;
  ctx.fillRect(board.x + nut - 4, board.y + 3, 5, board.h - 6);
  for (let k = 1; k <= L.frets; k++) {
    const metal = ctx.createLinearGradient(wireX(k) - 1.5, 0, wireX(k) + 1.5, 0);
    metal.addColorStop(0, '#8a8f98');
    metal.addColorStop(0.5, '#eef0f4');
    metal.addColorStop(1, '#7a7f88');
    ctx.strokeStyle = metal;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(wireX(k), board.y + 4);
    ctx.lineTo(wireX(k), board.y + board.h - 4);
    ctx.stroke();
  }
  const dot = Math.max(3, board.h * 0.05);
  for (const k of [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]) {
    if (k > L.frets) continue;
    const x = fretX(board, k, L.frets);
    const ys = k % 12 === 0 ? [board.y + board.h * 0.3, board.y + board.h * 0.7] : [board.y + board.h / 2];
    for (const y of ys) {
      const pearl = ctx.createRadialGradient(x - dot * 0.3, y - dot * 0.3, 0, x, y, dot);
      pearl.addColorStop(0, '#fffaf0');
      pearl.addColorStop(1, 'rgba(246,231,207,0.55)');
      ctx.fillStyle = pearl;
      ctx.beginPath();
      ctx.arc(x, y, dot, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(246,231,207,0.5)';
  ctx.font = `${Math.round(Math.max(8, board.h * 0.08))}px system-ui, sans-serif`;
  for (const k of [3, 5, 7, 9, 12, 15]) if (k <= L.frets) ctx.fillText(String(k), fretX(board, k, L.frets), board.y + board.h - 6);
  // strings: bronze wound strings (E A D), plain steel (G B e)
  for (let s = 0; s < 6; s++) {
    ctx.strokeStyle = s < 3 ? '#c9a36a' : '#d9dde3';
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 1 + (5 - s) * 0.4;
    ctx.beginPath();
    ctx.moveTo(board.x + 4, sY(s));
    ctx.lineTo(board.x + board.w - 4, sY(s));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const r = Math.max(6, board.h * 0.075);
  ctx.font = `bold ${Math.round(r * 1.1)}px system-ui, sans-serif`;
  // coming next: rings that close in
  for (const n of soon) {
    const k = 1 - (n.start - t) / 0.7;
    ctx.strokeStyle = STRING_COLORS[n.string];
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.4 + 0.6 * k;
    ctx.beginPath();
    ctx.arc(fretX(board, n.fret, L.frets), sY(n.string), r * (opts.reducedMotion ? 1.2 : 2.2 - k), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // to hold now: the string's colour on its fret, with the fret number and the finger badge
  for (const n of active) {
    const x = fretX(board, n.fret, L.frets);
    ctx.fillStyle = STRING_COLORS[n.string];
    ctx.shadowColor = STRING_COLORS[n.string];
    ctx.shadowBlur = opts.reducedMotion ? 0 : 12;
    ctx.beginPath();
    ctx.arc(x, sY(n.string), r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#09080a';
    ctx.font = `bold ${Math.round(r * 1.1)}px system-ui, sans-serif`;
    ctx.fillText(String(n.fret), x, sY(n.string) + 1);
    const f = fingers.get(n.id) ?? 0;
    if (f > 0) badge(ctx, x + r * 0.95, sY(n.string) - r * 0.95, r * 0.5, String(f));
    const bend = bendAt(n, t);
    if (Math.abs(bend) >= 0.25) {
      // bending now: an arrow toward the string it is pushed to, and how far
      ctx.fillStyle = IVORY;
      ctx.font = `bold ${Math.round(r * 1.1)}px system-ui, sans-serif`;
      const half = Math.round(bend * 2) / 2;
      ctx.fillText(`${half > 0 ? '↑' : '↓'}${Math.abs(half) === 0.5 ? '½' : Math.abs(half)}`, x + r * 2.1, sY(n.string) + 1);
    }
  }
  // what you are holding: on the expected note's position when the pitch matches, else its lowest position
  if (live) {
    for (const [pitch, ok] of live.pressed) {
      const at = [...active, ...soon].find((n) => n.pitch === pitch) ?? guitarPosition(pitch);
      if (!at) continue;
      ctx.strokeStyle = ok ? OK : BAD;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fretX(board, at.fret, L.frets), sY(at.string), r + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  if (opts.title) {
    ctx.textAlign = 'right';
    ctx.fillStyle = TEXT;
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(opts.title, hw.x + hw.w, hw.y + 8);
  }
  ctx.restore();
}

const TUNING = [40, 45, 50, 55, 59, 64];
/** the position nearest the nut for a pitch (for showing presses no note expects) */
export function guitarPosition(pitch: number): { string: number; fret: number } | null {
  for (let s = 5; s >= 0; s--) {
    const f = pitch - TUNING[s];
    if (f >= 0 && f <= 4) return { string: s, fret: f };
  }
  for (let s = 0; s < 6; s++) {
    const f = pitch - TUNING[s];
    if (f >= 0 && f <= 24) return { string: s, fret: f };
  }
  return null;
}

// ------------------------------------------------------------------ drums

/** left → right as a drummer sees the kit */
export const KIT_ORDER: DrumLane[] = ['hatClosed', 'hatOpen', 'hatPedal', 'crash', 'snare', 'rim', 'tomHigh', 'tomMid', 'kick', 'tomLow', 'ride'];
export const DRUM_COLORS: Record<DrumLane, string> = {
  crash: '#ffe66d', ride: '#ffb84d', hatOpen: '#9be7ff', hatClosed: '#4dc3ff', hatPedal: '#2f8fc4',
  snare: '#ff6b6b', rim: '#ff9aa8', tomHigh: '#5ce1a0', tomMid: '#3cc489', tomLow: '#2aa070', kick: '#b28dff',
};
export const DRUM_SHORT: Record<DrumLane, string> = {
  crash: 'Crash', ride: 'Ride', hatOpen: 'Open HH', hatClosed: 'Hi-hat', hatPedal: 'HH pedal', snare: 'Snare', rim: 'Rim', tomHigh: 'Tom 1', tomMid: 'Tom 2', tomLow: 'Floor', kick: 'Kick',
};
export function drumLanes(notes: DrumViewNote[]): DrumLane[] {
  const used = new Set(notes.map((n) => n.lane));
  return KIT_ORDER.filter((l) => used.has(l) && l !== 'kick');
}

/** rows of the beat grid, top to bottom as in drum notation: cymbals, snare and toms, kick at the bottom */
const GRID_ORDER: DrumLane[] = ['crash', 'ride', 'hatOpen', 'hatClosed', 'hatPedal', 'tomHigh', 'tomMid', 'snare', 'rim', 'tomLow', 'kick'];
const COUNT = ['', 'e', '&', 'a'];

export interface DrumBar {
  bar: number;
  /** the bar's beat times, plus where the next bar starts */
  beatTimes: number[];
  start: number;
  end: number;
}

/** the bar playing at time t, from the song's beats */
export function drumBarAt(beats: { t: number; bar: number; beat: number }[], t: number): DrumBar | null {
  if (beats.length < 2) return null;
  let k = from(beats.map((b) => ({ start: b.t })), t + 1e-6) - 1;
  if (k < 0) k = 0;
  while (k > 0 && beats[k].beat !== 1) k--;
  const bar = beats[k].bar;
  const times: number[] = [];
  let j = k;
  while (j < beats.length && beats[j].bar === bar) times.push(beats[j++].t);
  const spb = times.length > 1 ? times[times.length - 1] - times[times.length - 2] : beats[1].t - beats[0].t;
  const end = j < beats.length ? beats[j].t : times[times.length - 1] + spb;
  return { bar, beatTimes: [...times, end], start: times[0], end };
}

/** the 16th-note step (0 = beat 1) a time falls on within the bar, or -1 outside it */
export function drumStep(b: DrumBar, time: number): number {
  const n = b.beatTimes.length - 1;
  if (time < b.start - 0.04 || time >= b.end - 0.04) return -1;
  for (let j = 0; j < n; j++) {
    const a = b.beatTimes[j];
    const z = b.beatTimes[j + 1];
    if (time < z - (z - a) / 8 || j === n - 1) return Math.max(0, Math.min(n * 4 - 1, j * 4 + Math.round(((time - a) / (z - a)) * 4)));
  }
  return -1;
}

/** "1", "e", "&", "a" for each 16th of the bar */
export const countLabel = (step: number) => (step % 4 === 0 ? String(step / 4 + 1) : COUNT[step % 4]);

/** the bar as a step grid: a row per kit piece, a column per 16th, the count along the top, a playhead */
function beatGrid(ctx: CanvasRenderingContext2D, box: { x: number; y: number; w: number; h: number }, bar: DrumBar, notes: DrumViewNote[], t: number, opts: InstrumentViewOptions) {
  const steps = (bar.beatTimes.length - 1) * 4;
  const near = new Set<DrumLane>(['hatClosed', 'snare', 'kick']);
  const span = bar.end - bar.start;
  for (let i = from(notes, bar.start - span); i < notes.length && notes[i].start < bar.end + span; i++) near.add(notes[i].lane);
  const rows = GRID_ORDER.filter((l) => near.has(l) && (l === 'hatClosed' || l === 'snare' || l === 'kick' || notes.some((n) => n.lane === l)));
  if (!rows.length) return;
  ctx.save();
  ctx.fillStyle = 'rgba(20,18,23,0.9)';
  ctx.strokeStyle = 'rgba(205,151,83,0.3)';
  ctx.lineWidth = 1;
  roundRect(ctx, box.x, box.y, box.w, box.h, 12);
  ctx.fill();
  ctx.stroke();
  const pad = Math.max(8, box.w * 0.025);
  const labelW = Math.min(70, box.w * 0.18);
  const head = Math.max(30, Math.min(48, box.h * 0.18));
  const gx = box.x + pad + labelW;
  const gw = box.w - 2 * pad - labelW;
  const gy = box.y + pad + head;
  const gh = box.h - 2 * pad - head;
  const cw = gw / steps;
  const ch = Math.min(gh / rows.length, cw * 1.6);
  const now = drumStep(bar, t);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // the count now, big, and the bar number
  ctx.fillStyle = GOLD;
  ctx.font = `700 ${Math.round(head * 0.5)}px Outfit, system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText(now >= 0 ? (now % 4 === 0 ? `${now / 4 + 1}` : `${Math.floor(now / 4) + 1} ${COUNT[now % 4]}`) : '', box.x + pad, box.y + pad + head * 0.32);
  ctx.fillStyle = MUTED;
  ctx.font = `${Math.round(head * 0.26)}px system-ui, sans-serif`;
  ctx.fillText(`Bar ${bar.bar}`, box.x + pad, box.y + pad + head * 0.78);
  ctx.textAlign = 'center';
  // the count along the top
  for (let k = 0; k < steps; k++) {
    const x = gx + k * cw + cw / 2;
    const beat = k % 4 === 0;
    ctx.fillStyle = k === now ? IVORY : beat ? GOLD : MUTED;
    ctx.font = `${beat ? 700 : 400} ${Math.round(Math.min(cw * (beat ? 0.62 : 0.5), head * 0.42))}px system-ui, sans-serif`;
    ctx.fillText(countLabel(k), x, gy - head * 0.3);
  }
  // the playhead column
  if (now >= 0) {
    ctx.fillStyle = 'rgba(205,151,83,0.16)';
    roundRect(ctx, gx + now * cw + 1, gy - 2, cw - 2, rows.length * ch + 4, 4);
    ctx.fill();
  }
  // rows: the piece's name, then a cell per 16th (filled where it plays; brighter when it just played)
  const cells = new Map<string, DrumViewNote>();
  for (let i = from(notes, bar.start - 0.1); i < notes.length && notes[i].start < bar.end; i++) {
    const k = drumStep(bar, notes[i].start);
    if (k >= 0) cells.set(`${notes[i].lane}:${k}`, notes[i]);
  }
  rows.forEach((l, r) => {
    const y = gy + r * ch;
    ctx.fillStyle = DRUM_COLORS[l];
    ctx.textAlign = 'right';
    ctx.font = `600 ${Math.round(Math.max(10, Math.min(14, ch * 0.5)))}px system-ui, sans-serif`;
    ctx.fillText(DRUM_SHORT[l], gx - 8, y + ch / 2);
    ctx.textAlign = 'center';
    for (let k = 0; k < steps; k++) {
      const x = gx + k * cw;
      const n = cells.get(`${l}:${k}`);
      const size = Math.min(cw, ch) * 0.78;
      const cx = x + cw / 2 - size / 2;
      const cy = y + ch / 2 - size / 2;
      if (!n) {
        ctx.fillStyle = k % 4 === 0 ? 'rgba(246,231,207,0.08)' : 'rgba(246,231,207,0.035)';
        roundRect(ctx, cx, cy, size, size, size * 0.25);
        ctx.fill();
        continue;
      }
      const state = opts.noteStates?.get(n.id);
      const color = state === 'missed' ? BAD : isRight(state) ? OK : DRUM_COLORS[l];
      const ago = t - n.start;
      const flash = ago >= 0 && ago < 0.18 && !opts.reducedMotion ? 1 - ago / 0.18 : 0;
      ctx.globalAlpha = 0.55 + 0.45 * (n.velocity / 127);
      ctx.fillStyle = color;
      if (flash) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 16 * flash;
      }
      const grow = size * 0.12 * flash;
      roundRect(ctx, cx - grow, cy - grow, size + 2 * grow, size + 2 * grow, size * 0.25);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      if (n.velocity >= 110) {
        // an accent: a little mark, as ">" in drum notation
        ctx.fillStyle = '#09080a';
        ctx.font = `700 ${Math.round(size * 0.55)}px system-ui, sans-serif`;
        ctx.fillText('>', x + cw / 2, y + ch / 2 + 1);
      }
    }
  });
  ctx.restore();
}

export function renderDrums(ctx: CanvasRenderingContext2D, w: number, h: number, notes: DrumViewNote[], t: number, live: LiveOverlay | null, opts: InstrumentViewOptions & { pressedLanes?: Map<DrumLane, boolean>; lanes?: DrumLane[] } = {}) {
  const look = opts.lookahead ?? 2.2;
  // the kick has its own lane, in its place in the kit
  const base = opts.lanes ?? drumLanes(notes);
  const withKick = new Set<DrumLane>(base);
  if (notes.some((n) => n.lane === 'kick') || base.includes('kick')) withKick.add('kick');
  const lanes = KIT_ORDER.filter((l) => withKick.has(l));
  const portrait = h > w;
  const pad = Math.max(8, Math.min(w, h) * 0.03);
  const bar = opts.beats ? drumBarAt(opts.beats, t) : null;
  // the kit gets a big share: it is the picture people watch
  const kitH = Math.min(h * (portrait ? 0.32 : 0.42), (w - 2 * pad) * 0.48);
  const top = { x: pad, y: pad, w: w - 2 * pad, h: h - kitH - 3 * pad };
  let hw = top;
  let grid: { x: number; y: number; w: number; h: number } | null = null;
  if (bar) {
    if (portrait) {
      const gh = top.h * 0.42;
      grid = { x: top.x, y: top.y, w: top.w, h: gh };
      hw = { x: top.x, y: top.y + gh + pad, w: top.w, h: top.h - gh - pad };
    } else {
      const gw = top.w * 0.46;
      grid = { x: top.x + top.w - gw, y: top.y, w: gw, h: top.h };
      hw = { x: top.x, y: top.y, w: top.w - gw - pad, h: top.h };
    }
  }
  const kit = { x: pad, y: h - pad - kitH, w: w - 2 * pad, h: kitH };
  const hitY = hw.y + hw.h * 0.86;
  const pxPerSec = (hitY - hw.y) / look;
  const yOf = (sec: number) => hitY - (sec - t) * pxPerSec;
  const laneW = hw.w / Math.max(1, lanes.length);
  const laneX = (l: DrumLane) => hw.x + lanes.indexOf(l) * laneW + laneW / 2;
  ctx.save();
  stage(ctx, w, h);
  ctx.fillStyle = 'rgba(12,11,14,0.75)';
  roundRect(ctx, hw.x, hw.y, hw.w, hw.h, 12);
  ctx.fill();
  // lanes: a soft column of each piece's colour that brightens toward the hit line
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(Math.max(9, Math.min(13, laneW * 0.2)))}px system-ui, sans-serif`;
  lanes.forEach((l, i) => {
    const g = ctx.createLinearGradient(0, hw.y, 0, hitY);
    g.addColorStop(0, 'rgba(255,255,255,0.01)');
    g.addColorStop(1, `${DRUM_COLORS[l]}26`);
    ctx.fillStyle = g;
    ctx.fillRect(hw.x + i * laneW + 1, hw.y, laneW - 2, hitY - hw.y);
    ctx.fillStyle = DRUM_COLORS[l];
    ctx.fillText(DRUM_SHORT[l], laneX(l), hitY + (hw.y + hw.h - hitY) / 2 + 2);
  });
  // beat lines falling with the notes: every beat faint, each bar in gold with its count
  if (opts.beats) {
    ctx.font = `600 ${Math.round(Math.max(9, Math.min(12, laneW * 0.18)))}px system-ui, sans-serif`;
    for (let i = from(opts.beats.map((b) => ({ start: b.t })), t - 0.05); i < opts.beats.length; i++) {
      const b = opts.beats[i];
      const y = yOf(b.t);
      if (y < hw.y) break;
      ctx.strokeStyle = b.beat === 1 ? 'rgba(205,151,83,0.45)' : 'rgba(246,231,207,0.09)';
      ctx.lineWidth = b.beat === 1 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(hw.x + 4, y);
      ctx.lineTo(hw.x + hw.w - 4, y);
      ctx.stroke();
      ctx.fillStyle = b.beat === 1 ? GOLD : MUTED;
      ctx.textAlign = 'left';
      ctx.fillText(String(b.beat), hw.x + 6, y - 7);
      ctx.textAlign = 'center';
    }
  }
  // the hit line, glowing
  ctx.shadowColor = 'rgba(246,231,207,0.8)';
  ctx.shadowBlur = opts.reducedMotion ? 0 : 12;
  ctx.strokeStyle = 'rgba(246,231,207,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(hw.x, hitY);
  ctx.lineTo(hw.x + hw.w, hitY);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // notes: glossy gems; a burst at the line when each one lands; green when hit right
  const hits = new Map<DrumLane, KitHit>();
  const i0 = from(notes, t - 1.2);
  const gemH = Math.max(9, Math.min(20, laneW * 0.24));
  for (let i = i0; i < notes.length; i++) {
    const n = notes[i];
    if (n.start > t + look) break;
    const ago = t - n.start;
    if (ago >= 0) {
      const prev = hits.get(n.lane);
      if (!prev || ago < prev.age) hits.set(n.lane, { age: ago, velocity: n.velocity });
    }
    if (ago > 0.4) continue;
    const y = yOf(n.start);
    const state = opts.noteStates?.get(n.id);
    const color = state === 'missed' || state === 'wrong' ? BAD : isRight(state) ? OK : DRUM_COLORS[n.lane];
    ctx.globalAlpha = ago > 0 ? Math.max(0, 1 - ago / 0.4) : 1;
    const gw = laneW * 0.78 * (0.75 + 0.25 * (n.velocity / 127));
    const x0 = laneX(n.lane) - gw / 2;
    const gh = n.lane === 'kick' ? gemH * 0.75 : gemH;
    const gloss = ctx.createLinearGradient(0, y - gh / 2, 0, y + gh / 2);
    gloss.addColorStop(0, '#ffffff');
    gloss.addColorStop(0.35, color);
    gloss.addColorStop(1, `${color}99`);
    ctx.shadowColor = color;
    ctx.shadowBlur = opts.reducedMotion ? 0 : 10;
    ctx.fillStyle = gloss;
    roundRect(ctx, x0, y - gh / 2, gw, gh, gh / 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (ago >= 0 && ago < 0.25 && !opts.reducedMotion) {
      const k = 1 - ago / 0.25;
      const cx = laneX(n.lane);
      const burst = ctx.createRadialGradient(cx, hitY, 0, cx, hitY, laneW * 0.6 * (1.4 - k * 0.4));
      burst.addColorStop(0, `rgba(255,255,255,${0.7 * k})`);
      burst.addColorStop(0.4, `${color}88`);
      burst.addColorStop(1, `${color}00`);
      ctx.fillStyle = burst;
      ctx.fillRect(cx - laneW, hitY - laneW, laneW * 2, laneW * 2);
    }
  }
  ctx.globalAlpha = 1;

  if (grid && bar) beatGrid(ctx, grid, bar, notes, t, opts);

  // the kit
  const kitW = Math.min(kit.w, kit.h * 2.15);
  const box = { x: kit.x + (kit.w - kitW) / 2, y: kit.y, w: kitW, h: kit.h };
  const used = new Set<DrumLane>(notes.map((n) => n.lane));
  for (const l of lanes) used.add(l);
  drawKit(ctx, box, { hits, pressed: opts.pressedLanes, used, t, reducedMotion: opts.reducedMotion });
  if (opts.title) {
    ctx.textAlign = 'right';
    ctx.fillStyle = TEXT;
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(opts.title, hw.x + hw.w, hw.y + 8);
  }
  void live;
  ctx.restore();
}
