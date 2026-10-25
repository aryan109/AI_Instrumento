/**
 * A top-of-the-line acoustic drum kit, seen from above (the drummer sits at the bottom), drawn
 * with Canvas 2D: lacquered sparkle shells, chrome hoops and tension lugs, coated heads, a full
 * kick with its pedal and beater, bronze cymbals with lathing rings and a bell, chrome stands, a
 * throne, a rug and stage light. Hits make the head ripple and flash, cymbals wobble and shimmer,
 * the kick's beater strikes. Everything is a function of the hit ages it is given (no clocks, no
 * Math.random), so the same song time always draws the same frame. The resting kit is drawn once
 * into a cache when a canvas can be created (browser), and each frame adds only what moves.
 */
import type { DrumLane } from './instrument-views';

export interface KitBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface KitHit {
  /** seconds since the hit */
  age: number;
  velocity: number;
}

export interface KitState {
  /** most recent hit per piece (from the song), if within ~1.2 s */
  hits: Map<DrumLane, KitHit>;
  /** pieces the player is holding / just hit: true = right, false = wrong */
  pressed?: Map<DrumLane, boolean>;
  /** pieces this song uses (others are drawn dimmer) */
  used: Set<DrumLane>;
  /** song time, for the slow light sweep */
  t: number;
  reducedMotion?: boolean;
}

type Piece = 'hihat' | 'crash' | 'ride' | 'snare' | 'tom1' | 'tom2' | 'floor' | 'kick';

const LANE_PIECE: Record<DrumLane, Piece> = {
  hatClosed: 'hihat', hatOpen: 'hihat', hatPedal: 'hihat', crash: 'crash', ride: 'ride',
  snare: 'snare', rim: 'snare', tomHigh: 'tom1', tomMid: 'tom2', tomLow: 'floor', kick: 'kick',
};

/** centre (0–1 of the box) and radius (fraction of the box height) of each piece */
const LAYOUT: Record<Piece, { x: number; y: number; r: number; lugs: number }> = {
  kick: { x: 0.5, y: 0.6, r: 0.25, lugs: 10 },
  hihat: { x: 0.14, y: 0.52, r: 0.16, lugs: 0 },
  crash: { x: 0.28, y: 0.17, r: 0.2, lugs: 0 },
  ride: { x: 0.84, y: 0.27, r: 0.23, lugs: 0 },
  snare: { x: 0.33, y: 0.66, r: 0.15, lugs: 10 },
  tom1: { x: 0.415, y: 0.33, r: 0.12, lugs: 6 },
  tom2: { x: 0.585, y: 0.33, r: 0.13, lugs: 6 },
  floor: { x: 0.71, y: 0.66, r: 0.17, lugs: 8 },
};

const LABEL: Record<Piece, string> = { hihat: 'Hi-hat', crash: 'Crash', ride: 'Ride', snare: 'Snare', tom1: 'Tom 1', tom2: 'Tom 2', floor: 'Floor', kick: 'Kick' };

/** deterministic hash noise, 0–1 */
const hash = (i: number) => {
  let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

// ------------------------------------------------------------------ materials

const LACQUER = ['#2a0710', '#5b0f1f', '#8d1b2e', '#3a0912']; // black-cherry burst
const CHROME = ['#f6f8fb', '#9aa3ad', '#e6eaef', '#5d6670', '#d3d8de'];

function chromeRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, width: number) {
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  CHROME.forEach((c, i) => g.addColorStop(i / (CHROME.length - 1), c));
  ctx.strokeStyle = g;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // a thin dark line inside and a bright one outside read as a rolled steel hoop
  ctx.lineWidth = Math.max(0.6, width * 0.18);
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.arc(cx, cy, r - width / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(cx, cy, r + width / 2 - ctx.lineWidth, Math.PI * 1.05, Math.PI * 1.6);
  ctx.stroke();
}

function lug(ctx: CanvasRenderingContext2D, x: number, y: number, ang: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  const g = ctx.createLinearGradient(-size, 0, size, 0);
  g.addColorStop(0, '#5d6670');
  g.addColorStop(0.45, '#f3f5f8');
  g.addColorStop(1, '#7c858f');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect?.(-size * 0.45, -size, size * 0.9, size * 2, size * 0.4);
  if (!ctx.roundRect) ctx.rect(-size * 0.45, -size, size * 0.9, size * 2);
  ctx.fill();
  // the tension rod's square head on the hoop
  ctx.fillStyle = '#c9cfd6';
  ctx.fillRect(-size * 0.22, -size * 1.45, size * 0.44, size * 0.5);
  ctx.restore();
}

/** a drum from above: shadow, lacquered shell edge, lugs, chrome hoop, coated head */
function drum(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, lugs: number, seed: number) {
  // floor shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.ellipse(cx + r * 0.08, cy + r * 0.14, r * 1.1, r * 1.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // shell (the lacquer shows just outside the hoop): a burst finish with metal-flake sparkle
  const shell = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.2, cx, cy, r * 1.12);
  LACQUER.forEach((c, i) => shell.addColorStop(i / (LACQUER.length - 1), c));
  ctx.fillStyle = shell;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.1, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 70; i++) {
    const a = hash(seed * 997 + i) * Math.PI * 2;
    const d = r * (1.0 + hash(seed * 31 + i) * 0.09);
    ctx.fillStyle = `rgba(255,${200 + Math.floor(hash(i + seed) * 55)},${180 + Math.floor(hash(i * 3 + seed) * 70)},${0.25 + hash(i * 7 + seed) * 0.5})`;
    ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.1, 1.1);
  }
  // lugs around the shell
  for (let i = 0; i < lugs; i++) {
    const a = (i / lugs) * Math.PI * 2 + Math.PI / lugs;
    lug(ctx, cx + Math.cos(a) * r * 1.02, cy + Math.sin(a) * r * 1.02, a + Math.PI / 2, Math.max(2, r * 0.07));
  }
  // coated head: warm off-white, a little texture, darker toward the edge (the collar)
  const head = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r);
  head.addColorStop(0, '#fbf8f0');
  head.addColorStop(0.7, '#ece6d8');
  head.addColorStop(1, '#bdb5a3');
  ctx.fillStyle = head;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.93, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 160; i++) {
    const a = hash(seed * 113 + i * 5) * Math.PI * 2;
    const d = Math.sqrt(hash(seed * 7 + i * 11)) * r * 0.9;
    ctx.fillStyle = `rgba(120,110,90,${0.05 + hash(i + seed * 3) * 0.08})`;
    ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1.4, 1.4);
  }
  // stick wear in the middle
  const wear = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.35);
  wear.addColorStop(0, 'rgba(150,135,110,0.22)');
  wear.addColorStop(1, 'rgba(150,135,110,0)');
  ctx.fillStyle = wear;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.35, 0, Math.PI * 2);
  ctx.fill();
  chromeRing(ctx, cx, cy, r * 0.95, Math.max(2, r * 0.09));
}

/** the bass drum lying on its side under the toms: lacquered body, hoops, the pedal and beater */
function kickDrum(ctx: CanvasRenderingContext2D, b: KitBox, beater: number) {
  const L = LAYOUT.kick;
  const cx = b.x + L.x * b.w;
  const w = L.r * b.h * 2.1;
  const top = b.y + b.h * 0.3;
  const bottom = b.y + b.h * 0.86;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.roundRect?.(cx - w / 2 + w * 0.06, top + b.h * 0.04, w, bottom - top, w * 0.08);
  ctx.fill();
  const g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  g.addColorStop(0, '#1d0408');
  g.addColorStop(0.18, '#5b0f1f');
  g.addColorStop(0.42, '#b8344b');
  g.addColorStop(0.5, '#e57088');
  g.addColorStop(0.6, '#8d1b2e');
  g.addColorStop(1, '#1d0408');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect?.(cx - w / 2, top, w, bottom - top, w * 0.06);
  if (!ctx.roundRect) ctx.rect(cx - w / 2, top, w, bottom - top);
  ctx.fill();
  // sparkle
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(255,220,210,${0.15 + hash(i * 13) * 0.45})`;
    ctx.fillRect(cx - w / 2 + hash(i) * w, top + hash(i * 7 + 1) * (bottom - top), 1, 1);
  }
  // wooden hoops at both ends (with chrome claws)
  for (const y of [top, bottom]) {
    const hg = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    hg.addColorStop(0, '#3b2414');
    hg.addColorStop(0.5, '#a46a3a');
    hg.addColorStop(1, '#3b2414');
    ctx.fillStyle = hg;
    ctx.fillRect(cx - w / 2 - 2, y - b.h * 0.018, w + 4, b.h * 0.036);
    for (let i = 0; i < 4; i++) {
      const x = cx - w / 2 + ((i + 0.5) / 4) * w;
      const cg = ctx.createLinearGradient(x - 3, 0, x + 3, 0);
      cg.addColorStop(0, '#7c858f');
      cg.addColorStop(0.5, '#f3f5f8');
      cg.addColorStop(1, '#7c858f');
      ctx.fillStyle = cg;
      ctx.fillRect(x - 2.5, y - b.h * 0.022, 5, b.h * 0.044);
    }
  }
  // tension rods along the shell sides
  for (let i = 0; i < 5; i++) {
    const y = top + ((i + 0.5) / 5) * (bottom - top);
    for (const side of [-1, 1]) lug(ctx, cx + side * (w / 2 + 1), y, Math.PI / 2, Math.max(2, b.h * 0.018));
  }
  // pedal: footboard, chain, beater (moves forward on a hit)
  const pedalY = bottom + b.h * 0.02;
  ctx.fillStyle = '#2b2f35';
  ctx.beginPath();
  ctx.roundRect?.(cx - w * 0.12, pedalY, w * 0.24, b.h * 0.12, 4);
  ctx.fill();
  ctx.fillStyle = '#5a616b';
  for (let i = 0; i < 5; i++) ctx.fillRect(cx - w * 0.1, pedalY + b.h * 0.015 + i * b.h * 0.02, w * 0.2, 1.5);
  const bx = cx;
  const by = bottom - b.h * (0.02 + beater * 0.03);
  ctx.strokeStyle = '#c9cfd6';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bx, pedalY + 2);
  ctx.lineTo(bx, by);
  ctx.stroke();
  ctx.fillStyle = '#f1efe9';
  ctx.beginPath();
  ctx.arc(bx, by, b.h * 0.028, 0, Math.PI * 2);
  ctx.fill();
}

/** a bronze cymbal: lathed grooves, the bell, a specular band; `wobble` tilts it after a hit */
function cymbal(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, kind: 'crash' | 'ride' | 'hihat', sheen: number, wobble: number) {
  ctx.save();
  ctx.translate(cx, cy);
  // a struck cymbal sways: drawn as a slightly squashed, rotating ellipse
  ctx.rotate(wobble * 0.35);
  ctx.scale(1, 1 - Math.abs(wobble) * 0.12);
  const body = ctx.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.05, 0, 0, r);
  body.addColorStop(0, '#fff1c2');
  body.addColorStop(0.25, '#e0b25a');
  body.addColorStop(0.7, '#b07d2a');
  body.addColorStop(0.92, '#8a5c1c');
  body.addColorStop(1, '#5a3a10');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  // lathing: many fine concentric grooves
  const grooves = Math.round(r / 1.8);
  for (let i = 1; i < grooves; i++) {
    const rr = (i / grooves) * r;
    ctx.strokeStyle = i % 2 ? 'rgba(70,40,5,0.22)' : 'rgba(255,235,180,0.16)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  // the specular band sweeping round (light from the stage)
  if (typeof ctx.createConicGradient === 'function') {
    const c = ctx.createConicGradient(sheen, 0, 0);
    c.addColorStop(0, 'rgba(255,255,255,0)');
    c.addColorStop(0.04, 'rgba(255,250,225,0.55)');
    c.addColorStop(0.09, 'rgba(255,255,255,0)');
    c.addColorStop(0.5, 'rgba(255,255,255,0)');
    c.addColorStop(0.54, 'rgba(255,250,225,0.4)');
    c.addColorStop(0.59, 'rgba(255,255,255,0)');
    c.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // bell (bigger on the ride)
  const bell = r * (kind === 'ride' ? 0.3 : 0.22);
  const bg = ctx.createRadialGradient(-bell * 0.3, -bell * 0.3, 1, 0, 0, bell);
  bg.addColorStop(0, '#fff6d8');
  bg.addColorStop(0.6, '#d9a54b');
  bg.addColorStop(1, '#7c5218');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(0, 0, bell, 0, Math.PI * 2);
  ctx.fill();
  // edge, felt and wing nut
  ctx.strokeStyle = 'rgba(40,22,2,0.8)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#2a2a2a';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(2, r * 0.06), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d0d5db';
  ctx.fillRect(-r * 0.09, -1.5, r * 0.18, 3);
  ctx.restore();
}

/** a stand's tripod: three folding legs around its base */
function tripod(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, width: number) {
  for (const a of [Math.PI * 0.5, Math.PI * 1.17, Math.PI * 1.83]) stand(ctx, x, y, x + Math.cos(a) * size, y + Math.sin(a) * size, width * 0.75, false);
  ctx.fillStyle = '#2b2f35';
  ctx.beginPath();
  ctx.arc(x, y, width * 1.3, 0, Math.PI * 2);
  ctx.fill();
}

function stand(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, width: number, shadow = true) {
  ctx.save();
  ctx.lineCap = 'round';
  if (shadow) {
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = width + 3;
    ctx.beginPath();
    ctx.moveTo(x0 + 3, y0 + 4);
    ctx.lineTo(x1 + 3, y1 + 4);
    ctx.stroke();
  }
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, '#6c747e');
  g.addColorStop(0.5, '#eef1f5');
  g.addColorStop(1, '#8a929c');
  ctx.strokeStyle = g;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.restore();
}

/** rug, light pool, throne, stands — everything below the drums */
function floor(ctx: CanvasRenderingContext2D, b: KitBox) {
  const rug = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
  rug.addColorStop(0, '#1b1020');
  rug.addColorStop(1, '#120a16');
  ctx.fillStyle = rug;
  ctx.beginPath();
  ctx.roundRect?.(b.x, b.y, b.w, b.h, 12);
  if (!ctx.roundRect) ctx.rect(b.x, b.y, b.w, b.h);
  ctx.fill();
  // a woven border
  ctx.strokeStyle = 'rgba(170,110,60,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(b.x + 10, b.y + 10, b.w - 20, b.h - 20);
  ctx.strokeStyle = 'rgba(170,110,60,0.18)';
  ctx.setLineDash?.([6, 5]);
  ctx.strokeRect(b.x + 18, b.y + 18, b.w - 36, b.h - 36);
  ctx.setLineDash?.([]);
  // the spotlight pool
  const spot = ctx.createRadialGradient(b.x + b.w / 2, b.y + b.h * 0.45, b.h * 0.1, b.x + b.w / 2, b.y + b.h * 0.5, b.w * 0.55);
  spot.addColorStop(0, 'rgba(255,230,190,0.16)');
  spot.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = spot;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  const at = (p: Piece) => ({ x: b.x + LAYOUT[p].x * b.w, y: b.y + LAYOUT[p].y * b.h });
  // stands: booms from the kit's edge to each cymbal, the hi-hat rod, the snare basket
  const sw = Math.max(2, b.h * 0.018);
  const c = at('crash');
  const cBase = { x: c.x - b.h * 0.2, y: b.y + b.h * 0.42 };
  tripod(ctx, cBase.x, cBase.y, b.h * 0.09, sw);
  stand(ctx, cBase.x, cBase.y, c.x, c.y, sw);
  const rd = at('ride');
  const rBase = { x: rd.x + b.h * 0.2, y: b.y + b.h * 0.6 };
  tripod(ctx, rBase.x, rBase.y, b.h * 0.09, sw);
  stand(ctx, rBase.x, rBase.y, rd.x, rd.y, sw);
  const hh = at('hihat');
  tripod(ctx, hh.x, hh.y, b.h * 0.12, sw);
  stand(ctx, hh.x, hh.y, hh.x + b.h * 0.01, b.y + b.h * 0.86, sw);
  const sn = at('snare');
  tripod(ctx, sn.x, sn.y, b.h * 0.18, sw);
  const fl = at('floor');
  for (const a of [0.9, 2.3, 5.4]) stand(ctx, fl.x, fl.y, fl.x + Math.cos(a) * b.h * 0.22, fl.y + Math.sin(a) * b.h * 0.22, sw * 0.8);
  // hi-hat pedal footboard
  ctx.fillStyle = '#2b2f35';
  ctx.beginPath();
  ctx.roundRect?.(hh.x - b.h * 0.035, b.y + b.h * 0.85, b.h * 0.07, b.h * 0.13, 4);
  ctx.fill();
  // throne: a padded round seat at the bottom
  const tx = b.x + b.w * 0.5;
  const ty = b.y + b.h * 1.02;
  const seat = ctx.createRadialGradient(tx - b.h * 0.04, ty - b.h * 0.05, 2, tx, ty, b.h * 0.16);
  seat.addColorStop(0, '#4a4a52');
  seat.addColorStop(1, '#141418');
  ctx.save();
  ctx.beginPath();
  ctx.rect(b.x, b.y, b.w, b.h);
  ctx.clip();
  ctx.fillStyle = seat;
  ctx.beginPath();
  ctx.arc(tx, ty, b.h * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------------ the kit

let cache: { key: string; canvas: HTMLCanvasElement | OffscreenCanvas } | null = null;

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

/** everything that does not move: floor, stands, kick, drums */
function drawStatic(ctx: CanvasRenderingContext2D, b: KitBox, used: Set<DrumLane>) {
  floor(ctx, b);
  kickDrum(ctx, b, 0);
  const t1 = { x: b.x + LAYOUT.tom1.x * b.w, y: b.y + LAYOUT.tom1.y * b.h };
  const t2 = { x: b.x + LAYOUT.tom2.x * b.w, y: b.y + LAYOUT.tom2.y * b.h };
  const mount = { x: b.x + LAYOUT.kick.x * b.w, y: b.y + b.h * 0.42 };
  stand(ctx, mount.x, mount.y, t1.x, t1.y, Math.max(2.5, b.h * 0.022));
  stand(ctx, mount.x, mount.y, t2.x, t2.y, Math.max(2.5, b.h * 0.022));
  ctx.fillStyle = '#c9cfd6';
  ctx.beginPath();
  ctx.arc(mount.x, mount.y, b.h * 0.02, 0, Math.PI * 2);
  ctx.fill();
  for (const p of ['floor', 'snare', 'tom1', 'tom2'] as Piece[]) {
    const L = LAYOUT[p];
    drum(ctx, b.x + L.x * b.w, b.y + L.y * b.h, L.r * b.h, L.lugs, p.length * 17 + L.lugs);
  }
  // the snare's throw-off lever on the shell
  const sx = b.x + LAYOUT.snare.x * b.w + LAYOUT.snare.r * b.h * 1.05;
  const sy = b.y + LAYOUT.snare.y * b.h;
  ctx.fillStyle = '#d9dee4';
  ctx.fillRect(sx - 2, sy - b.h * 0.025, b.h * 0.035, b.h * 0.05);
  void used;
}

const pieceUsed = (p: Piece, used: Set<DrumLane>) => (Object.keys(LANE_PIECE) as DrumLane[]).some((l) => LANE_PIECE[l] === p && used.has(l));

export function drawKit(ctx: CanvasRenderingContext2D, b: KitBox, s: KitState) {
  // the resting kit: cached when possible (the textures are hundreds of small fills)
  const key = `${Math.round(b.w)}x${Math.round(b.h)}`;
  const off = cache?.key === key ? cache.canvas : makeCanvas(Math.ceil(b.w), Math.ceil(b.h * 1.0) + 2);
  if (off && cache?.key !== key) {
    const octx = off.getContext('2d') as CanvasRenderingContext2D;
    drawStatic(octx, { x: 0, y: 0, w: b.w, h: b.h }, s.used);
    cache = { key, canvas: off };
  }
  if (off) ctx.drawImage(off as CanvasImageSource, b.x, b.y);
  else drawStatic(ctx, b, s.used);

  const hitOf = (p: Piece): KitHit | undefined => {
    let best: KitHit | undefined;
    for (const [lane, h] of s.hits) if (LANE_PIECE[lane] === p && (!best || h.age < best.age)) best = h;
    return best;
  };
  const motion = s.reducedMotion ? 0 : 1;

  // the kick's beater, then the drums' hits: a flash and ripples across the head
  const kh = hitOf('kick');
  if (kh && kh.age < 0.25) {
    const k = 1 - kh.age / 0.25;
    kickDrum(ctx, b, k * motion);
    const L = LAYOUT.kick;
    const glow = ctx.createRadialGradient(b.x + L.x * b.w, b.y + b.h * 0.62, 2, b.x + L.x * b.w, b.y + b.h * 0.62, L.r * b.h * 1.3);
    glow.addColorStop(0, `rgba(178,141,255,${0.45 * k})`);
    glow.addColorStop(1, 'rgba(178,141,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(b.x, b.y, b.w, b.h);
    // the drums are on top of the kick: draw them again over the glow
    for (const p of ['tom1', 'tom2'] as Piece[]) {
      const T = LAYOUT[p];
      drum(ctx, b.x + T.x * b.w, b.y + T.y * b.h, T.r * b.h, T.lugs, p.length * 17 + T.lugs);
    }
  }
  for (const p of ['floor', 'snare', 'tom1', 'tom2'] as Piece[]) {
    const h = hitOf(p);
    if (!h || h.age > 0.6) continue;
    const L = LAYOUT[p];
    const cx = b.x + L.x * b.w;
    const cy = b.y + L.y * b.h;
    const r = L.r * b.h * 0.9;
    const k = 1 - h.age / 0.6;
    const v = 0.5 + 0.5 * (h.velocity / 127);
    const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    flash.addColorStop(0, `rgba(255,255,255,${0.55 * k * v})`);
    flash.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = flash;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    if (motion) {
      for (let i = 0; i < 3; i++) {
        const rr = (h.age * 2.4 + i * 0.18) * r;
        if (rr > r) continue;
        ctx.strokeStyle = `rgba(255,${p === 'snare' ? 120 : 220},${p === 'snare' ? 120 : 180},${0.6 * (1 - rr / r) * v})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, rr, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // cymbals on top: resting sheen moves slowly with the light; a hit wobbles and sparkles
  for (const p of ['hihat', 'crash', 'ride'] as ('hihat' | 'crash' | 'ride')[]) {
    const L = LAYOUT[p];
    const cx = b.x + L.x * b.w;
    const cy = b.y + L.y * b.h;
    const r = L.r * b.h;
    const h = hitOf(p);
    const age = h?.age ?? 9;
    const decay = Math.exp(-age * (p === 'hihat' ? 9 : 2.4));
    const wobble = motion * decay * Math.sin(age * 38) * (h ? 0.5 + 0.5 * (h.velocity / 127) : 0);
    // shadow on the floor
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(cx + r * 0.12, cy + r * 0.2, r, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
    if (p === 'hihat') {
      // two plates: open hats show the bottom one offset
      const open = s.hits.get('hatOpen') && (s.hits.get('hatOpen')!.age < 0.35 ? 1 : 0);
      cymbal(ctx, cx + (open ? r * 0.06 : r * 0.02), cy + (open ? r * 0.08 : r * 0.02), r * 0.98, 'hihat', 1.2, 0);
    }
    cymbal(ctx, cx, cy, r, p, s.t * 0.25 + L.x * 6 + wobble, wobble);
    if (h && age < 0.5 && motion) {
      // sparkles on the bronze, placed by the hit's own hash (same for the same frame)
      const n = Math.round(10 * decay * (h.velocity / 127)) + 2;
      for (let i = 0; i < n; i++) {
        const a = hash(Math.floor(age * 1000) + i * 37 + L.lugs) * Math.PI * 2;
        const d = (0.3 + 0.65 * hash(i * 91 + 7)) * r;
        const sz = 1.5 + 2.5 * decay;
        ctx.fillStyle = `rgba(255,248,220,${0.9 * decay})`;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, sz, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // names and the player's own hits
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(Math.max(9, Math.min(13, b.h * 0.045)))}px system-ui, sans-serif`;
  for (const p of Object.keys(LAYOUT) as Piece[]) {
    const L = LAYOUT[p];
    const cx = b.x + L.x * b.w;
    const cy = b.y + L.y * b.h + (p === 'kick' ? b.h * 0.2 : L.r * b.h + 10);
    const used = pieceUsed(p, s.used);
    ctx.fillStyle = used ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.35)';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    ctx.fillText(LABEL[p], cx, Math.min(cy, b.y + b.h - 8));
  }
  ctx.shadowBlur = 0;
  for (const [lane, ok] of s.pressed ?? []) {
    const p = LANE_PIECE[lane];
    const L = LAYOUT[p];
    ctx.strokeStyle = ok ? '#5ce1a0' : '#ff5c7a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(b.x + L.x * b.w, b.y + (p === 'kick' ? 0.72 : L.y) * b.h, L.r * b.h * (p === 'kick' ? 0.6 : 1.08), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
