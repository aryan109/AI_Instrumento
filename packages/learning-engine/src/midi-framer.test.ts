import { describe, expect, it } from 'vitest';
import { MidiFramer } from './midi-framer';

const frame = (...chunks: number[][]) => {
  const out: number[][] = [];
  const f = new MidiFramer((m) => out.push(m));
  for (const c of chunks) f.feed(c);
  return out;
};

describe('MIDI framer (Android / iOS byte streams)', () => {
  it('splits messages and running status', () => {
    expect(frame([0x90, 60, 100, 62, 90, 64, 80, 0x80, 60, 0])).toEqual([[0x90, 60, 100], [0x90, 62, 90], [0x90, 64, 80], [0x80, 60, 0]]);
  });
  it('joins a message split over packets; real-time bytes in the middle are their own', () => {
    expect(frame([0x99, 38], [0xf8, 110], [0xc0, 25])).toEqual([[0xf8], [0x99, 38, 110], [0xc0, 25]]);
  });
  it('skips SysEx and stray data', () => {
    expect(frame([40, 41], [0xf0, 0x7e, 0x00, 0xf7, 0x90, 40, 1])).toEqual([[0x90, 40, 1]]);
  });
  it('pitch bend and program change from a MIDI guitar', () => {
    expect(frame([0xe3, 0x00, 0x50, 0xc3, 26])).toEqual([[0xe3, 0x00, 0x50], [0xc3, 26]]);
  });
});
