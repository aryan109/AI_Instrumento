import { describe, expect, it } from 'vitest';
import { bendAt, drumLanes, fretX, guitarLayout, guitarPosition, renderDrums, renderGuitar, tabLabel, type DrumViewNote, type GuitarViewNote } from './instrument-views';

/** a 2D context that records every call and property write, to compare frames */
function recorder() {
  const log: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, k: string) =>
      k in target
        ? target[k]
        : (...args: unknown[]) => {
            log.push(`${k}(${args.map((a) => (typeof a === 'number' ? a.toFixed(2) : String(a))).join(',')})`);
            // gradients: an object that records its colour stops too
            if (k.startsWith('create')) return { addColorStop: (o: number, c: string) => void log.push(`stop(${o.toFixed(2)},${c})`) };
          },
    set: (_, k: string, v) => (log.push(`${k}=${v}`), true),
  });
  const target: Record<string, unknown> = {};
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}

const gNotes: GuitarViewNote[] = [
  { id: 0, start: 1, end: 1.4, pitch: 60, velocity: 90, string: 4, fret: 1 },
  { id: 1, start: 1.5, end: 2, pitch: 62, velocity: 90, string: 4, fret: 3 },
  { id: 2, start: 2, end: 3, pitch: 64, velocity: 90, string: 5, fret: 0 },
];
const dNotes: DrumViewNote[] = [
  { id: 0, start: 1, pitch: 36, velocity: 100, lane: 'kick' },
  { id: 1, start: 1, pitch: 42, velocity: 80, lane: 'hatClosed' },
  { id: 2, start: 1.5, pitch: 38, velocity: 100, lane: 'snare' },
  { id: 3, start: 2, pitch: 49, velocity: 110, lane: 'crash' },
];

describe('instrument views', () => {
  it('the fretboard and highway fit any shape of screen; frets narrow toward the body', () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [800, 800], [360, 640], [2560, 600]]) {
      const L = guitarLayout(w, h, 12);
      for (const r of [L.highway, L.board]) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(w);
        expect(r.y + r.h).toBeLessThanOrEqual(h);
      }
      expect(L.highway.y + L.highway.h).toBeLessThanOrEqual(L.board.y);
      const xs = Array.from({ length: L.frets + 1 }, (_, k) => fretX(L.board, k, L.frets));
      for (let k = 1; k < xs.length; k++) expect(xs[k]).toBeGreaterThan(xs[k - 1]);
      expect(xs[1] - xs[0]).toBeGreaterThan(xs[L.frets] - xs[L.frets - 1]);
      expect(xs[L.frets]).toBeLessThanOrEqual(L.board.x + L.board.w);
    }
  });
  it('bends read like tab: 7b9 up, 7\\5 down; the amount at any moment', () => {
    const n = { fret: 7, bends: [{ t: 1.1, semitones: 1 }, { t: 1.3, semitones: 2 }, { t: 1.6, semitones: 0 }] };
    expect(tabLabel(n)).toBe('7b9');
    expect(tabLabel({ fret: 7, bends: [{ t: 1, semitones: -2 }] })).toBe('7\\5');
    expect(tabLabel({ fret: 3 })).toBe('3');
    expect(bendAt(n, 1.0)).toBe(0);
    expect(bendAt(n, 1.4)).toBe(2);
    expect(bendAt(n, 1.7)).toBe(0);
    const r = recorder();
    renderGuitar(r.ctx, 1280, 720, [{ id: 9, start: 1, end: 2, pitch: 59, velocity: 90, string: 2, fret: 4, bends: n.bends }], 1.4, null);
    expect(r.log.some((l) => l.startsWith('fillText(4b6,'))).toBe(true);
    expect(r.log.some((l) => l.startsWith('fillText(↑2,'))).toBe(true);
  });
  it('positions for presses no note expects; kit lanes in kit order', () => {
    expect(guitarPosition(64)).toEqual({ string: 5, fret: 0 });
    expect(guitarPosition(40)).toEqual({ string: 0, fret: 0 });
    expect(guitarPosition(30)).toBeNull();
    expect(drumLanes(dNotes)).toEqual(['hatClosed', 'crash', 'snare']);
  });
  it('a frame is a pure function of time: the same t draws the same picture', () => {
    for (const draw of [
      (c: CanvasRenderingContext2D, t: number) => renderGuitar(c, 1280, 720, gNotes, t, null),
      (c: CanvasRenderingContext2D, t: number) => renderDrums(c, 1280, 720, dNotes, t, null),
    ]) {
      const a = recorder();
      const b = recorder();
      const c = recorder();
      draw(a.ctx, 1.2);
      draw(b.ctx, 1.2);
      draw(c.ctx, 1.9);
      expect(a.log).toEqual(b.log);
      expect(a.log).not.toEqual(c.log);
    }
  });
  it('the note being played shows its fret number on the board; live presses are marked', () => {
    const r = recorder();
    renderGuitar(r.ctx, 1280, 720, gNotes, 1.2, { now: 0, pressed: new Map([[60, true]]), hints: [], pulses: [] });
    expect(r.log.filter((l) => l.startsWith('fillText(1,')).length).toBeGreaterThanOrEqual(2); // highway + board
    expect(r.log).toContain('strokeStyle=#5ce1a0');
    const d = recorder();
    renderDrums(d.ctx, 1280, 720, dNotes, 1.05, null, { pressedLanes: new Map([['snare', false]]) });
    expect(d.log).toContain('strokeStyle=#ff5c7a');
  });
});
