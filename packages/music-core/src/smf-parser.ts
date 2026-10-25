/**
 * Pure TypeScript Standard MIDI File (SMF) Parser.
 * Handles Format 0 and Format 1, running status, meta events, CC64 sustain, FIFO note pairing, and dangling notes.
 */

export interface RawMidiNote {
  pitch: number;
  velocity: number;
  startTick: number;
  endTick: number;
  keyUpTick: number;
  trackIndex: number;
  channel: number;
  /** tick of the note-off as written (before any minimum-length rule) */
  offTick: number;
  /** sustain pedal: tick the pedal released it (or a re-strike / end of track cut it) */
  releaseTick?: number;
  /** no note-off before the end of the track */
  dangling?: boolean;
  /** pitch bends while the note sounds (a MIDI guitar's bends and slides), in semitones */
  bends?: { tick: number; semitones: number }[];
}

export interface RawTrack {
  index: number;
  name: string;
  program: number | null;
  channels: Set<number>;
  notes: RawMidiNote[];
  /** tick of the track's last event */
  endTick: number;
}

/** a pitch-bend message; `semitones` uses the channel's bend range at that moment (RPN 0, default ±2) */
interface BendEvent {
  tick: number;
  channel: number;
  semitones: number;
}

/** bends on the note's channel from its start (the bend already in place) until it ends */
function attachBends(notes: RawMidiNote[], bends: BendEvent[]) {
  if (!bends.length) return;
  const byChannel = new Map<number, BendEvent[]>();
  for (const b of bends) {
    if (!byChannel.has(b.channel)) byChannel.set(b.channel, []);
    byChannel.get(b.channel)!.push(b);
  }
  for (const n of notes) {
    const list = byChannel.get(n.channel);
    if (!list) continue;
    const before = [...list].reverse().find((b) => b.tick <= n.startTick);
    const during = list.filter((b) => b.tick > n.startTick && b.tick < n.endTick);
    const out = [...(before && before.semitones !== 0 ? [{ tick: n.startTick, semitones: before.semitones }] : []), ...during.map((b) => ({ tick: b.tick, semitones: b.semitones }))];
    if (out.some((b) => Math.abs(b.semitones) >= 0.05)) n.bends = out;
  }
}

export interface ParsedSmf {
  format: number;
  ticksPerBeat: number;
  tracks: RawTrack[];
  tempoEvents: Map<number, number>; // tick -> µs per beat
  timeSignatures: { tick: number; numerator: number; denominator: number }[];
  keySignatures: { tick: number; key: string; scale: 'major' | 'minor' }[];
  totalTicks: number;
}

export class SmfParseError extends Error {
  constructor(message: string) {
    super(`SMF Parse Error: ${message}`);
    this.name = 'SmfParseError';
  }
}

export function parseSmf(buffer: ArrayBuffer | Uint8Array): ParsedSmf {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let offset = 0;

  function readString(len: number): string {
    if (offset + len > bytes.length) throw new SmfParseError('Unexpected end of file while reading string');
    let str = '';
    for (let i = 0; i < len; i++) str += String.fromCharCode(bytes[offset++]);
    return str;
  }

  function readUint16(): number {
    if (offset + 2 > bytes.length) throw new SmfParseError('Unexpected end of file while reading uint16');
    const val = (bytes[offset] << 8) | bytes[offset + 1];
    offset += 2;
    return val;
  }

  function readUint32(): number {
    if (offset + 4 > bytes.length) throw new SmfParseError('Unexpected end of file while reading uint32');
    const val =
      ((bytes[offset] << 24) >>> 0) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3];
    offset += 4;
    return val;
  }

  function readVarLen(): number {
    let result = 0;
    let b: number;
    do {
      if (offset >= bytes.length) throw new SmfParseError('Unexpected end of file in variable length quantity');
      b = bytes[offset++];
      result = (result << 7) | (b & 0x7f);
    } while (b & 0x80);
    return result;
  }

  // 1. Read MThd
  const headerId = readString(4);
  if (headerId !== 'MThd') {
    throw new SmfParseError(`Invalid header signature "${headerId}", expected "MThd"`);
  }

  const headerLen = readUint32();
  if (headerLen < 6) throw new SmfParseError(`Invalid header length: ${headerLen}`);

  const format = readUint16();
  const trackCount = readUint16();
  const timeDivision = readUint16();

  if (timeDivision & 0x8000) {
    // SMPTE time format - fallback to 480
    // (most musical files use positive ticks per beat)
  }
  const ticksPerBeat = timeDivision & 0x7fff || 480;

  // Skip any extra header bytes beyond 6
  offset += headerLen - 6;

  const tempoEvents = new Map<number, number>();
  const timeSignatures: { tick: number; numerator: number; denominator: number }[] = [];
  const keySignatures: { tick: number; key: string; scale: 'major' | 'minor' }[] = [];
  const tracks: RawTrack[] = [];
  let maxTick = 0;

  // 2. Read Tracks
  for (let tIdx = 0; tIdx < trackCount && offset < bytes.length; tIdx++) {
    const chunkType = readString(4);
    const chunkLen = readUint32();
    const trackEnd = offset + chunkLen;
    if (trackEnd > bytes.length) throw new SmfParseError(`Track ${tIdx} runs past the end of the file (truncated?)`);

    if (chunkType !== 'MTrk') {
      // Skip unknown chunk
      offset = trackEnd;
      continue;
    }

    const trackData: RawTrack = {
      index: tIdx,
      name: `Track ${tIdx}`,
      program: null,
      channels: new Set(),
      notes: [],
      endTick: 0,
    };
    let named = false;

    let tick = 0;
    let runningStatus: number | null = null;
    const openNotes = new Map<string, { startTick: number; velocity: number }[]>();
    const pedalDown = new Map<number, boolean>();
    const sustainedNotes = new Map<number, RawMidiNote[]>();
    const bendEvents: BendEvent[] = [];
    const bendRange = new Map<number, number>(); // channel -> semitones (RPN 0)
    const rpn = new Map<number, [number, number]>(); // channel -> [MSB, LSB] of the selected RPN

    while (offset < trackEnd && offset < bytes.length) {
      const delta = readVarLen();
      tick += delta;
      if (tick > maxTick) maxTick = tick;

      let status = bytes[offset];
      if (status >= 0x80) {
        offset++;
        if (status < 0xf0) {
          runningStatus = status;
        } else {
          runningStatus = null;
        }
      } else {
        if (runningStatus === null) {
          throw new SmfParseError(`Missing running status at offset ${offset}`);
        }
        status = runningStatus;
      }

      const type = status >> 4;
      const channel = status & 0x0f;

      if (status === 0xff) {
        // Meta Event
        const metaType = bytes[offset++];
        const metaLen = readVarLen();
        const metaData = bytes.slice(offset, offset + metaLen);
        offset += metaLen;

        if (metaType === 0x03) {
          // Track Name
          let name = '';
          for (let i = 0; i < metaData.length; i++) name += String.fromCharCode(metaData[i]);
          // the first name wins (later 0x03 events are usually instrument labels)
          if (!named) {
            trackData.name = name.trim() || trackData.name;
            named = true;
          }
        } else if (metaType === 0x51 && metaLen === 3) {
          // Set Tempo: µs per quarter note
          const usPerBeat = (metaData[0] << 16) | (metaData[1] << 8) | metaData[2];
          tempoEvents.set(tick, usPerBeat);
        } else if (metaType === 0x58 && metaLen >= 2) {
          // Time Signature
          const numerator = metaData[0];
          const denominator = Math.pow(2, metaData[1]);
          timeSignatures.push({ tick, numerator, denominator });
        } else if (metaType === 0x59 && metaLen >= 2) {
          // Key Signature: sf (signed byte, -7 to +7), mi (0 = major, 1 = minor)
          const sf = (metaData[0] << 24) >> 24;
          const mi = metaData[1] === 1 ? 'minor' : 'major';
          const MAJOR_KEYS = ['Cb', 'Gb', 'Db', 'Ab', 'Eb', 'Bb', 'F', 'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
          const MINOR_KEYS = ['Abm', 'Ebm', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm', 'Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'A#m'];
          const keyName = mi === 'major' ? MAJOR_KEYS[sf + 7] || 'C' : MINOR_KEYS[sf + 7] || 'Am';
          keySignatures.push({ tick, key: keyName, scale: mi });
        } else if (metaType === 0x2f) {
          // End of Track
          break;
        }
      } else if (status === 0xf0 || status === 0xf7) {
        // Sysex Event
        const sysexLen = readVarLen();
        offset += sysexLen;
        trackData.channels.add(0); // as the reference parser does (mido gives sysex no channel)
      } else {
        // Standard Channel Events
        trackData.channels.add(channel);

        if (type === 0x8 || (type === 0x9 && bytes[offset + 1] === 0)) {
          // Note Off
          const note = bytes[offset++];
          offset++; // ignore release velocity
          const key = `${channel}:${note}`;
          const queue = openNotes.get(key);
          if (queue && queue.length > 0) {
            const open = queue.shift()!;
            const keyUpTick = Math.max(open.startTick + Math.round(ticksPerBeat * 0.1), tick);
            const n: RawMidiNote = {
              pitch: note,
              velocity: open.velocity,
              startTick: open.startTick,
              endTick: keyUpTick,
              keyUpTick,
              trackIndex: tIdx,
              channel,
              offTick: tick,
            };
            trackData.notes.push(n);
            if (pedalDown.get(channel)) {
              if (!sustainedNotes.has(channel)) sustainedNotes.set(channel, []);
              sustainedNotes.get(channel)!.push(n);
            }
          }
        } else if (type === 0x9) {
          // Note On
          const note = bytes[offset++];
          const velocity = bytes[offset++];
          const key = `${channel}:${note}`;

          // Re-strike cuts ringing sustained note of the same pitch
          const sustained = sustainedNotes.get(channel);
          if (sustained) {
            for (const n of sustained) {
              if (n.pitch === note) {
                n.endTick = Math.max(n.keyUpTick, tick);
                n.releaseTick = tick;
              }
            }
            sustainedNotes.set(
              channel,
              sustained.filter((n) => n.pitch !== note),
            );
          }

          if (!openNotes.has(key)) openNotes.set(key, []);
          openNotes.get(key)!.push({ startTick: tick, velocity });
        } else if (type === 0xb) {
          // Control Change
          const controller = bytes[offset++];
          const value = bytes[offset++];
          if (controller === 101 || controller === 100) {
            const cur = rpn.get(channel) ?? [127, 127];
            rpn.set(channel, controller === 101 ? [value, cur[1]] : [cur[0], value]);
          } else if (controller === 6 && (rpn.get(channel) ?? [127, 127]).every((v) => v === 0)) {
            bendRange.set(channel, value); // RPN 0 data entry: pitch-bend range in semitones
          }
          if (controller === 64) {
            // Sustain pedal CC64
            const isDown = value >= 64;
            const wasDown = pedalDown.get(channel) || false;
            if (wasDown && !isDown) {
              // Pedal release: end all sustained notes
              const notes = sustainedNotes.get(channel) || [];
              for (const n of notes) {
                n.endTick = Math.max(n.keyUpTick, tick);
                n.releaseTick = tick;
              }
              sustainedNotes.delete(channel);
            }
            pedalDown.set(channel, isDown);
          }
        } else if (type === 0xc) {
          // Program Change
          const program = bytes[offset++];
          if (trackData.program === null) trackData.program = program;
        } else if (type === 0xe) {
          // Pitch bend: 14 bits, 8192 = centre
          const v = (bytes[offset] | (bytes[offset + 1] << 7)) - 8192;
          offset += 2;
          bendEvents.push({ tick, channel, semitones: Math.round(((v / 8192) * (bendRange.get(channel) ?? 2)) * 100) / 100 });
        } else if (type === 0xa) {
          // Polyphonic aftertouch (2 bytes)
          offset += 2;
        } else if (type === 0xd) {
          // Channel pressure (1 byte)
          offset += 1;
        }
      }
    }

    trackData.endTick = tick;
    attachBends(trackData.notes, bendEvents);
    // Dangling notes (no note-off): keep their real pitch and channel
    const danglingDur = Math.round(ticksPerBeat * 0.5);
    for (const [key, queue] of openNotes.entries()) {
      const [chStr, pitchStr] = key.split(':');
      for (const open of queue) {
        const keyUpTick = Math.max(open.startTick + danglingDur, Math.min(tick, open.startTick + ticksPerBeat * 8));
        trackData.notes.push({
          pitch: Number(pitchStr),
          velocity: open.velocity,
          startTick: open.startTick,
          endTick: keyUpTick,
          keyUpTick,
          trackIndex: tIdx,
          channel: Number(chStr),
          offTick: keyUpTick,
          dangling: true,
        });
      }
    }

    // Flush remaining sustained notes to end of track
    for (const notes of sustainedNotes.values()) {
      for (const n of notes) {
        n.endTick = Math.max(n.keyUpTick, tick);
        n.releaseTick = tick;
      }
    }

    trackData.notes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);
    tracks.push(trackData);
    offset = trackEnd; // ensure we land precisely at the next chunk
  }

  if (timeSignatures.length === 0) {
    timeSignatures.push({ tick: 0, numerator: 4, denominator: 4 });
  }

  return {
    format,
    ticksPerBeat,
    tracks,
    tempoEvents,
    timeSignatures,
    keySignatures,
    totalTicks: maxTick,
  };
}

// ------------------------------------------------------------------------------------ seconds

/** reference timing rules (services/analyzer midi_parse.py): kept identical for parity */
export const MIN_NOTE_SEC = 0.05;
export const DANGLING_SEC = 0.25;
export const DANGLING_MAX_SEC = 4;
const DEFAULT_US_PER_BEAT = 500_000;

export interface TimedNote {
  pitch: number;
  velocity: number;
  channel: number;
  trackIndex: number;
  startTick: number;
  start: number;
  /** finger released */
  keyUp: number;
  /** sounding end (sustain pedal) */
  end: number;
  /** pitch bends while it sounds (song seconds, semitones) */
  bends?: { t: number; semitones: number }[];
}

export interface TimedSmf {
  tracks: { index: number; name: string; channels: Set<number>; program: number | null; notes: TimedNote[] }[];
  timeSignatures: { tick: number; sec: number; numerator: number; denominator: number }[];
  key: string | null;
  durationSec: number;
  noteCount: number;
  tickToSec: (tick: number) => number;
}

/**
 * Seconds for every note under the file's tempo map, with the same rules as the Python analyzer:
 * minimum length 50 ms, dangling notes 0.25–4 s, the sustain pedal extending the sounding end.
 */
export function smfToSeconds(smf: ParsedSmf): TimedSmf {
  const events = new Map(smf.tempoEvents);
  if (!events.has(0)) events.set(0, DEFAULT_US_PER_BEAT);
  const ticks = [...events.keys()].sort((a, b) => a - b);
  const tempos = ticks.map((t) => events.get(t)!);
  const secs = [0];
  for (let i = 1; i < ticks.length; i++) secs.push(secs[i - 1] + ((ticks[i] - ticks[i - 1]) * tempos[i - 1]) / 1e6 / smf.ticksPerBeat);
  const tickToSec = (tick: number) => {
    let lo = 0;
    let hi = ticks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ticks[mid] <= tick) lo = mid;
      else hi = mid - 1;
    }
    return secs[lo] + ((tick - ticks[lo]) * tempos[lo]) / 1e6 / smf.ticksPerBeat;
  };

  let duration = 0;
  let count = 0;
  const tracks = smf.tracks.map((t) => {
    const endOfTrack = tickToSec(t.endTick);
    const notes = t.notes.map((n): TimedNote => {
      const start = tickToSec(n.startTick);
      let keyUp: number;
      let end: number;
      if (n.dangling) {
        keyUp = Math.max(start + DANGLING_SEC, Math.min(endOfTrack, start + DANGLING_MAX_SEC));
        end = keyUp;
      } else {
        keyUp = Math.max(start + MIN_NOTE_SEC, tickToSec(n.offTick));
        end = n.releaseTick !== undefined ? Math.max(keyUp, tickToSec(n.releaseTick)) : keyUp;
      }
      duration = Math.max(duration, end);
      const timed: TimedNote = { pitch: n.pitch, velocity: n.velocity, channel: n.channel, trackIndex: n.trackIndex, startTick: n.startTick, start, keyUp, end };
      if (n.bends) timed.bends = n.bends.map((b) => ({ t: tickToSec(b.tick), semitones: b.semitones }));
      return timed;
    });
    notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    count += notes.length;
    return { index: t.index, name: t.name, channels: t.channels, program: t.program, notes };
  });
  const timeSignatures = smf.timeSignatures.map((ts) => ({ ...ts, sec: tickToSec(ts.tick) })).sort((a, b) => a.sec - b.sec);
  return { tracks, timeSignatures, key: smf.keySignatures[0]?.key ?? null, durationSec: duration, noteCount: count, tickToSec };
}
