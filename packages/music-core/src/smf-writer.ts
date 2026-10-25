/**
 * Standard MIDI File writer (plan P4.5): a recorded performance becomes an ordinary .mid file, so it
 * goes through the same import, lesson builder and deterministic exporter as any other song.
 * Format 0, one track, fixed tempo; times are written exactly (no quantisation unless asked).
 */

export interface WrittenNote {
  pitch: number;
  velocity: number;
  /** seconds from the start of the recording */
  start: number;
  end: number;
}

export interface SmfWriteOptions {
  bpm: number;
  /** ticks per quarter note; 960 at 120 BPM ≈ 0.52 ms per tick */
  ticksPerBeat: number;
  trackName: string;
  timeSig: [number, number];
  /** snap starts and ends to this many divisions of a beat (4 = 16ths); 0 = exact (default) */
  quantize: number;
}

const DEFAULTS: SmfWriteOptions = { bpm: 120, ticksPerBeat: 960, trackName: 'Performance', timeSig: [4, 4], quantize: 0 };

function vlq(n: number): number[] {
  const out = [n & 0x7f];
  let v = n >>> 7;
  while (v > 0) {
    out.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return out;
}

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];

export function writeSmf(notes: WrittenNote[], options: Partial<SmfWriteOptions> = {}): Uint8Array {
  const o = { ...DEFAULTS, ...options };
  const tps = (o.ticksPerBeat * o.bpm) / 60; // ticks per second
  const grid = o.quantize > 0 ? o.ticksPerBeat / o.quantize : 0;
  const toTick = (sec: number) => {
    const t = Math.max(0, Math.round(sec * tps));
    return grid ? Math.round(t / grid) * grid : t;
  };
  const events: { tick: number; order: number; bytes: number[] }[] = [];
  for (const n of notes) {
    const on = toTick(n.start);
    let off = toTick(n.end);
    if (off <= on) off = on + (grid || 1);
    const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));
    events.push({ tick: on, order: 1, bytes: [0x90, pitch, vel] });
    events.push({ tick: off, order: 0, bytes: [0x80, pitch, 0] }); // offs first at the same tick
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const name = [...new TextEncoder().encode(o.trackName)];
  const usPerBeat = Math.round(60_000_000 / o.bpm);
  const den = Math.round(Math.log2(o.timeSig[1]));
  const track: number[] = [
    ...vlq(0), 0xff, 0x03, ...vlq(name.length), ...name,
    ...vlq(0), 0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff,
    ...vlq(0), 0xff, 0x58, 0x04, o.timeSig[0], den, 24, 8,
  ];
  let last = 0;
  for (const e of events) {
    track.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  track.push(...vlq(0), 0xff, 0x2f, 0x00);
  const header = [0x4d, 0x54, 0x68, 0x64, ...u32(6), ...u16(0), ...u16(1), ...u16(o.ticksPerBeat)];
  return new Uint8Array([...header, 0x4d, 0x54, 0x72, 0x6b, ...u32(track.length), ...track]);
}

// ------------------------------------------------------------------ multi-track, in ticks (C6.3)

export interface TickNote {
  tick: number;
  dur: number;
  pitch: number;
  velocity: number;
}

export interface TickTrack {
  name: string;
  /** 0–15; 9 is General MIDI drums */
  channel: number;
  /** General MIDI program (not sent on the drum channel) */
  program?: number | null;
  notes: TickNote[];
}

export interface MultiTrackOptions {
  ppq: number;
  /** tempo changes; the first should be at tick 0 */
  tempos: { tick: number; usPerBeat: number }[];
  timeSig: [number, number];
  title?: string;
  tracks: TickTrack[];
}

function trackChunk(body: number[]): number[] {
  return [0x4d, 0x54, 0x72, 0x6b, ...u32(body.length), ...body];
}

/**
 * Format 1 file: a conductor track (title, tempo map, time signature) and one track per part, with
 * the exact ticks given (nothing is re-timed), so the file re-imports with identical notes.
 */
export function writeMultiTrackSmf(o: MultiTrackOptions): Uint8Array {
  const enc = (s: string) => [...new TextEncoder().encode(s)];
  const den = Math.round(Math.log2(o.timeSig[1]));
  const conductor: { tick: number; bytes: number[] }[] = [];
  if (o.title) conductor.push({ tick: 0, bytes: [0xff, 0x03, ...vlq(enc(o.title).length), ...enc(o.title)] });
  conductor.push({ tick: 0, bytes: [0xff, 0x58, 0x04, o.timeSig[0], den, 24, 8] });
  for (const t of [...o.tempos].sort((a, b) => a.tick - b.tick)) {
    const us = Math.max(1, Math.min(0xffffff, Math.round(t.usPerBeat)));
    conductor.push({ tick: Math.max(0, Math.round(t.tick)), bytes: [0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff] });
  }
  const serial = (events: { tick: number; bytes: number[] }[]) => {
    const body: number[] = [];
    let last = 0;
    for (const e of events) {
      body.push(...vlq(e.tick - last), ...e.bytes);
      last = e.tick;
    }
    body.push(...vlq(0), 0xff, 0x2f, 0x00);
    return trackChunk(body);
  };
  const chunks = [serial(conductor)];
  for (const tr of o.tracks) {
    const ch = Math.max(0, Math.min(15, tr.channel));
    const ev: { tick: number; order: number; bytes: number[] }[] = [{ tick: 0, order: -2, bytes: [0xff, 0x03, ...vlq(enc(tr.name).length), ...enc(tr.name)] }];
    if (ch !== 9 && tr.program !== null && tr.program !== undefined) ev.push({ tick: 0, order: -1, bytes: [0xc0 | ch, tr.program & 0x7f] });
    for (const n of tr.notes) {
      const on = Math.max(0, Math.round(n.tick));
      const off = Math.max(on + 1, Math.round(n.tick + n.dur));
      const pitch = Math.max(0, Math.min(127, Math.round(n.pitch)));
      const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));
      ev.push({ tick: on, order: 1, bytes: [0x90 | ch, pitch, vel] });
      ev.push({ tick: off, order: 0, bytes: [0x80 | ch, pitch, 0] });
    }
    ev.sort((a, b) => a.tick - b.tick || a.order - b.order);
    chunks.push(serial(ev));
  }
  const header = [0x4d, 0x54, 0x68, 0x64, ...u32(6), ...u16(1), ...u16(chunks.length), ...u16(o.ppq)];
  return new Uint8Array([...header, ...chunks.flat()]);
}
