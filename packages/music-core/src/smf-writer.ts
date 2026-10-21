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
