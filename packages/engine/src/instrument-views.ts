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
}

const STRING_COLORS = ['#ff6b6b', '#ffb84d', '#ffe66d', '#5ce1a0', '#4dc3ff', '#b28dff'];
const STRING_NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];
const BG = '#0b0a16';
const LINE = 'rgba(255,255,255,0.14)';
const TEXT = 'rgba(255,255,255,0.85)';
const OK = '#5ce1a0';
const BAD = '#ff5c7a';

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

export interface GuitarLayout {
  highway: { x: number; y: number; w: number; h: number };
  board: { x: number; y: number; w: number; h: number };
  nowX: number;
  frets: number;
}

export function guitarLayout(w: number, h: number, maxFret: number): GuitarLayout {
  const portrait = h > w;
  const pad = Math.max(8, Math.min(w, h) * 0.03);
  const boardH = Math.min(h * (portrait ? 0.3 : 0.36), (w - 2 * pad) * 0.22);
  const highway = { x: pad, y: pad, w: w - 2 * pad, h: h - boardH - 3 * pad };
  const board = { x: pad, y: h - pad - boardH, w: w - 2 * pad, h: boardH };
  return { highway, board, nowX: highway.x + highway.w * (portrait ? 0.16 : 0.12), frets: Math.max(12, Math.min(24, maxFret + 2)) };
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

export function renderGuitar(ctx: CanvasRenderingContext2D, w: number, h: number, notes: GuitarViewNote[], t: number, live: LiveOverlay | null, opts: InstrumentViewOptions = {}) {
  const look = opts.lookahead ?? 3;
  const maxFret = notes.reduce((m, n) => Math.max(m, n.fret), 0);
  const L = guitarLayout(w, h, maxFret);
  const { highway: hw, board } = L;
  ctx.save();
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  const laneH = hw.h / 6;
  const laneY = (s: number) => hw.y + (5 - s) * laneH + laneH / 2; // high e on top
  const pxPerSec = (hw.x + hw.w - L.nowX) / look;
  const xOf = (sec: number) => L.nowX + (sec - t) * pxPerSec;

  // lanes
  ctx.font = `${Math.round(Math.min(14, laneH * 0.45))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let s = 0; s < 6; s++) {
    const y = laneY(s);
    ctx.strokeStyle = STRING_COLORS[s];
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1 + (5 - s) * 0.35;
    ctx.beginPath();
    ctx.moveTo(hw.x + 18, y);
    ctx.lineTo(hw.x + hw.w, y);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = STRING_COLORS[s];
    ctx.fillText(STRING_NAMES[s], hw.x + 8, y);
  }
  // now line
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(L.nowX, hw.y);
  ctx.lineTo(L.nowX, hw.y + hw.h);
  ctx.stroke();

  // notes on the highway
  const i0 = from(notes, t - 8);
  const active: GuitarViewNote[] = [];
  const soon: GuitarViewNote[] = [];
  const noteH = Math.max(10, laneH * 0.72);
  ctx.font = `bold ${Math.round(noteH * 0.62)}px system-ui, sans-serif`;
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
    ctx.globalAlpha = past ? 0.3 : 1;
    ctx.fillStyle = state === 'missed' || state === 'wrong' ? BAD : STRING_COLORS[n.string];
    roundRect(ctx, x0 - noteH / 2, y - noteH / 2, x1 - x0, noteH, noteH * 0.3);
    ctx.fill();
    if (playing && !opts.reducedMotion) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = '#0b0a16';
    const label = tabLabel(n);
    if (label.length > 2) {
      ctx.textAlign = 'left';
      ctx.fillText(label, x0 - noteH * 0.35, y + 1);
      ctx.textAlign = 'center';
    } else ctx.fillText(label, x0, y + 1);
    if (n.bends?.length) {
      // the bend's shape over the note, like the curve in tab
      ctx.strokeStyle = '#fff';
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

  // fretboard
  ctx.fillStyle = '#2a1d14';
  roundRect(ctx, board.x, board.y, board.w, board.h, 8);
  ctx.fill();
  const sY = (s: number) => board.y + board.h * 0.1 + ((5 - s) * board.h * 0.8) / 5;
  // fret wires and inlays
  const scale = (k: number) => 1 - Math.pow(2, -k / 12);
  const nut = board.w * 0.06;
  const wireX = (k: number) => board.x + nut + ((board.w - nut) * scale(k)) / scale(L.frets);
  ctx.fillStyle = '#e8e0d0';
  ctx.fillRect(board.x + nut - 3, board.y + 4, 4, board.h - 8);
  ctx.strokeStyle = 'rgba(220,220,230,0.55)';
  ctx.lineWidth = 2;
  for (let k = 1; k <= L.frets; k++) {
    ctx.beginPath();
    ctx.moveTo(wireX(k), board.y + 4);
    ctx.lineTo(wireX(k), board.y + board.h - 4);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  const dot = Math.max(3, board.h * 0.05);
  for (const k of [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]) {
    if (k > L.frets) continue;
    const x = fretX(board, k, L.frets);
    const ys = k % 12 === 0 ? [board.y + board.h * 0.3, board.y + board.h * 0.7] : [board.y + board.h / 2];
    for (const y of ys) {
      ctx.beginPath();
      ctx.arc(x, y, dot, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // fret numbers under the board area (inside, bottom edge)
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = `${Math.round(Math.max(8, board.h * 0.08))}px system-ui, sans-serif`;
  for (const k of [3, 5, 7, 9, 12, 15]) if (k <= L.frets) ctx.fillText(String(k), fretX(board, k, L.frets), board.y + board.h - 6);
  // strings
  for (let s = 0; s < 6; s++) {
    ctx.strokeStyle = STRING_COLORS[s];
    ctx.globalAlpha = 0.8;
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
  // to hold now
  for (const n of active) {
    const x = fretX(board, n.fret, L.frets);
    ctx.fillStyle = STRING_COLORS[n.string];
    ctx.beginPath();
    ctx.arc(x, sY(n.string), r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0b0a16';
    ctx.fillText(String(n.fret), x, sY(n.string) + 1);
    const bend = bendAt(n, t);
    if (Math.abs(bend) >= 0.25) {
      // bending now: an arrow toward the string it is pushed to, and how far
      ctx.fillStyle = '#fff';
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
/** pad centres on the kit drawing (0–1 of its box) and radius (of its height) */
const PADS: Record<DrumLane, [number, number, number]> = {
  hatClosed: [0.12, 0.48, 0.17], hatOpen: [0.12, 0.48, 0.17], hatPedal: [0.17, 0.86, 0.09],
  crash: [0.24, 0.17, 0.2], snare: [0.32, 0.62, 0.17], rim: [0.32, 0.62, 0.17],
  tomHigh: [0.42, 0.3, 0.13], tomMid: [0.58, 0.3, 0.13], kick: [0.5, 0.7, 0.24], tomLow: [0.72, 0.62, 0.18], ride: [0.86, 0.3, 0.21],
};

export function drumLanes(notes: DrumViewNote[]): DrumLane[] {
  const used = new Set(notes.map((n) => n.lane));
  return KIT_ORDER.filter((l) => used.has(l) && l !== 'kick');
}

export function renderDrums(ctx: CanvasRenderingContext2D, w: number, h: number, notes: DrumViewNote[], t: number, live: LiveOverlay | null, opts: InstrumentViewOptions & { pressedLanes?: Map<DrumLane, boolean>; lanes?: DrumLane[] } = {}) {
  const look = opts.lookahead ?? 2.2;
  const lanes = opts.lanes ?? drumLanes(notes);
  const portrait = h > w;
  const pad = Math.max(8, Math.min(w, h) * 0.03);
  const kitH = Math.min(h * (portrait ? 0.32 : 0.36), (w - 2 * pad) * 0.5);
  const hw = { x: pad, y: pad, w: w - 2 * pad, h: h - kitH - 3 * pad };
  const kit = { x: pad, y: h - pad - kitH, w: w - 2 * pad, h: kitH };
  const hitY = hw.y + hw.h * 0.9;
  const pxPerSec = (hitY - hw.y) / look;
  const yOf = (sec: number) => hitY - (sec - t) * pxPerSec;
  const laneW = hw.w / Math.max(1, lanes.length);
  const laneX = (l: DrumLane) => hw.x + lanes.indexOf(l) * laneW + laneW / 2;
  ctx.save();
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  // lanes and their names at the hit line
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(Math.min(13, laneW * 0.16))}px system-ui, sans-serif`;
  lanes.forEach((l, i) => {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)';
    ctx.fillRect(hw.x + i * laneW, hw.y, laneW, hw.h);
    ctx.fillStyle = DRUM_COLORS[l];
    ctx.fillText(DRUM_SHORT[l], laneX(l), hitY + (hw.y + hw.h - hitY) / 2 + 2);
  });
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(hw.x, hitY);
  ctx.lineTo(hw.x + hw.w, hitY);
  ctx.stroke();

  const due = new Map<DrumLane, number>(); // lane → how recently it was due (0 = now … 1 = long ago)
  const i0 = from(notes, t - 0.4);
  const gemH = Math.max(8, Math.min(18, laneW * 0.18));
  for (let i = i0; i < notes.length; i++) {
    const n = notes[i];
    if (n.start > t + look) break;
    const y = yOf(n.start);
    const ago = t - n.start;
    if (ago >= 0 && ago < 0.2) due.set(n.lane, Math.min(due.get(n.lane) ?? 1, ago / 0.2));
    const state = opts.noteStates?.get(n.id);
    ctx.globalAlpha = ago > 0 ? Math.max(0, 1 - ago / 0.4) : 1;
    const color = state === 'missed' || state === 'wrong' ? BAD : DRUM_COLORS[n.lane];
    ctx.fillStyle = color;
    if (n.lane === 'kick') {
      roundRect(ctx, hw.x + 4, y - gemH * 0.3, hw.w - 8, gemH * 0.6, gemH * 0.3);
      ctx.fill();
    } else {
      const gw = laneW * 0.72 * (0.75 + 0.25 * (n.velocity / 127));
      roundRect(ctx, laneX(n.lane) - gw / 2, y - gemH / 2, gw, gemH, gemH / 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  // the kit
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  roundRect(ctx, kit.x, kit.y, kit.w, kit.h, 10);
  ctx.fill();
  const kitW = Math.min(kit.w, kit.h * 2.1);
  const kx = kit.x + (kit.w - kitW) / 2;
  const present = new Set<DrumLane>([...lanes, ...(notes.some((n) => n.lane === 'kick') ? (['kick'] as DrumLane[]) : [])]);
  for (const l of KIT_ORDER) {
    if ((l === 'hatOpen' || l === 'rim') && !present.has(l)) continue;
    const [px, py, pr] = PADS[l];
    const x = kx + px * kitW;
    const y = kit.y + py * kit.h;
    const rad = pr * kit.h * 0.55;
    const d = due.get(l === 'hatOpen' ? 'hatOpen' : l);
    const hit = opts.pressedLanes?.get(l);
    ctx.globalAlpha = present.has(l) ? 1 : 0.35;
    ctx.fillStyle = l === 'kick' ? '#1b1630' : '#191426';
    ctx.strokeStyle = DRUM_COLORS[l];
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (d !== undefined) {
      ctx.globalAlpha = opts.reducedMotion ? 0.8 : 1 - d * 0.7;
      ctx.fillStyle = DRUM_COLORS[l];
      ctx.beginPath();
      ctx.arc(x, y, rad * (opts.reducedMotion ? 1 : 1 - d * 0.25), 0, Math.PI * 2);
      ctx.fill();
    }
    if (hit !== undefined) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = hit ? OK : BAD;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, rad + 5, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = TEXT;
    ctx.font = `${Math.round(Math.max(9, Math.min(13, rad * 0.45)))}px system-ui, sans-serif`;
    ctx.fillText(DRUM_SHORT[l], x, y);
  }
  void live;
  ctx.restore();
}
