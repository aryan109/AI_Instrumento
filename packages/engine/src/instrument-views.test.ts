import { describe, expect, it } from 'vitest';
import { bendAt, chordGroups, chordNameOf, countLabel, drumBarAt, drumLanes, drumStep, fretX, guitarFingers, guitarLayout, guitarPosition, renderDrums, renderGuitar, tabLabel, type DrumViewNote, type GuitarViewNote } from './instrument-views';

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
    expect(r.log).toContain('strokeStyle=#2fb97c');
    const d = recorder();
    renderDrums(d.ctx, 1280, 720, dNotes, 1.05, null, { pressedLanes: new Map([['snare', false]]) });
    expect(d.log).toContain('strokeStyle=#ff5c7a');
  });

  it('names chords from their notes, bass first: G, Am, D7, C/E, E5', () => {
    expect(chordNameOf([43, 47, 50, 55, 59, 67])).toBe('G');
    expect(chordNameOf([45, 52, 57, 60, 64])).toBe('Am');
    expect(chordNameOf([50, 57, 60, 66])).toBe('D7');
    expect(chordNameOf([52, 55, 60, 64])).toBe('C/E');
    expect(chordNameOf([40, 47, 52])).toBe('E5');
    expect(chordNameOf([60])).toBeNull();
    expect(chordNameOf([60, 61, 62])).toBeNull();
  });
  it('a chord is 3+ strings at once; strummed down on the beat and up between beats', () => {
    const g = (id: number, start: number, string: number, fret: number, pitch: number): GuitarViewNote => ({ id, start, end: start + 0.4, pitch, velocity: 90, string, fret });
    // C major (x32010) on beat 1, again on the "and"
    const C = (t: number, id: number) => [g(id, t, 1, 3, 48), g(id + 1, t + 0.01, 2, 2, 52), g(id + 2, t + 0.02, 3, 0, 55), g(id + 3, t + 0.03, 4, 1, 60), g(id + 4, t + 0.04 - 0.005, 5, 0, 64)];
    const notes = [...C(1, 0), ...C(1.25, 10), g(20, 2, 5, 3, 67)];
    const beats = [0.5, 1, 1.5, 2].map((t, i) => ({ t, bar: 1, beat: i + 1 }));
    const cs = chordGroups(notes, beats);
    expect(cs.map((c) => [c.name, c.strum])).toEqual([['C', 'down'], ['C', 'up']]);
    expect(cs[0].ids).toHaveLength(5);
    // fingers for the C shape: ring on 3, middle on 2, index on 1, open strings 0
    const f = guitarFingers(notes);
    expect([0, 1, 2, 3, 4].map((id) => f.get(id))).toEqual([3, 2, 0, 1, 0]);
  });
  it('fingers follow the hand: one finger per fret, the hand moves only when a note is out of reach', () => {
    const run = [5, 7, 8, 5, 10, 12, 10].map((fret, i): GuitarViewNote => ({ id: i, start: i * 0.5, end: i * 0.5 + 0.4, pitch: 64 + fret, velocity: 90, string: 5, fret }));
    const f = guitarFingers(run);
    expect(run.map((n) => f.get(n.id))).toEqual([1, 3, 4, 1, 1, 3, 1]);
  });
  it('the drum grid: the bar at any time, the 16th a hit falls on, and the count 1 e & a', () => {
    const beats = Array.from({ length: 12 }, (_, i) => ({ t: 1 + i * 0.5, bar: Math.floor(i / 4) + 1, beat: (i % 4) + 1 }));
    const b = drumBarAt(beats, 3.3)!;
    expect(b.bar).toBe(2);
    expect(b.beatTimes).toEqual([3, 3.5, 4, 4.5, 5]);
    expect(drumStep(b, 3)).toBe(0);
    expect(drumStep(b, 3.25)).toBe(2); // the "&" of 1
    expect(drumStep(b, 4.125)).toBe(9); // the "e" of 3
    expect(drumStep(b, 5)).toBe(-1); // next bar
    expect([0, 1, 2, 3, 4, 14].map(countLabel)).toEqual(['1', 'e', '&', 'a', '2', '&']);
  });
  it('the kick gets its own lane and the bar is drawn as a grid with its count', () => {
    const beats = Array.from({ length: 8 }, (_, i) => ({ t: i * 0.5, bar: Math.floor(i / 4) + 1, beat: (i % 4) + 1 }));
    for (const [w, h] of [[1280, 720], [390, 844]]) {
      const r = recorder();
      renderDrums(r.ctx, w, h, dNotes, 1.0, null, { beats });
      expect(r.log.some((l) => l.startsWith('fillText(Kick,'))).toBe(true);
      expect(r.log.some((l) => l.startsWith('fillText(Bar 1,'))).toBe(true);
      expect(r.log.some((l) => l.startsWith('fillText(e,'))).toBe(true);
    }
  });
  it('the guitar shows the chord box and the bouncing ball for a chord song', () => {
    const g = (id: number, string: number, fret: number, pitch: number): GuitarViewNote => ({ id, start: 1, end: 2, pitch, velocity: 90, string, fret });
    const G = [g(0, 0, 3, 43), g(1, 1, 2, 47), g(2, 2, 0, 50), g(3, 3, 0, 55), g(4, 4, 0, 59), g(5, 5, 3, 67)];
    const r = recorder();
    renderGuitar(r.ctx, 1280, 720, G, 1.2, null);
    expect(r.log.filter((l) => l.startsWith('fillText(G ↓,')).length).toBeGreaterThanOrEqual(1);
    expect(r.log).toContain('fillStyle=#eb892d'); // amber finger badges
  });
});
