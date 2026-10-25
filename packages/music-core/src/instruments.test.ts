import { describe, expect, it } from 'vitest';
import { writeMultiTrackSmf, type TickTrack } from './smf-writer';
import { availableViews, classifyPart, fingerGuitar, instrumentParts, instrumentTimeline, looksPerString, programFamily } from './instruments';
import { TUNING } from './guitar';
import { LANE_NOTE } from './drums';

const q = 480;
const notes = (pitches: number[], step = q) => pitches.map((p, i) => ({ tick: i * step, dur: step - 20, pitch: p, velocity: 90 }));

function song(extra: TickTrack[] = []): Uint8Array {
  const tracks: TickTrack[] = [
    { name: 'Melody', channel: 0, program: 0, notes: notes([72, 74, 76, 77, 79, 77, 76, 74]) },
    { name: 'Track 3', channel: 2, program: 25, notes: notes([52, 55, 59, 64, 52, 55, 59, 64]) },
    { name: 'Kit', channel: 9, program: null, notes: notes([36, 42, 38, 42, 36, 40, 38, 49, 60], q / 2) },
    ...extra,
  ];
  return writeMultiTrackSmf({ ppq: q, tempos: [{ tick: 0, usPerBeat: 500000 }], timeSig: [4, 4], title: 'Test', tracks });
}

// a MIDI guitar: strings on channels 1–6 (0-based 0–5), each note on its string's channel
const perString: TickTrack[] = [0, 1, 2, 3, 4, 5].map((s) => ({ name: 'MIDI Guitar', channel: s, program: 26, notes: [0, 3, 5].map((f, k) => ({ tick: (s * 3 + k) * q, dur: q - 20, pitch: TUNING[s] + f, velocity: 80 })) }));

describe('instruments', () => {
  it('General MIDI families', () => {
    expect(programFamily(0)).toBe('piano');
    expect(programFamily(25)).toBe('guitar');
    expect(programFamily(33)).toBe('bass');
    expect(programFamily(40)).toBe('other');
    expect(programFamily(null)).toBeNull();
  });
  it('finds piano, guitar and drums in a mixed file, with reasons', () => {
    const parts = instrumentParts(song());
    const by = Object.fromEntries(parts.map((p) => [p.name, p]));
    expect(by['Melody'].instrument).toBe('piano');
    expect(by['Track 3'].instrument).toBe('guitar');
    expect(by['Track 3'].why).toMatch(/General MIDI/);
    expect(by['Kit'].instrument).toBe('drums');
    expect(by['Kit'].why).toMatch(/channel 10/);
    expect(availableViews(parts)).toEqual(['piano', 'guitar', 'drums']);
  });
  it('recognises a MIDI guitar from one channel per string', () => {
    const notesBy = perString.flatMap((t) => t.notes.map((n) => ({ pitch: n.pitch, channel: t.channel })));
    expect(looksPerString(notesBy)).toBe(true);
    expect(looksPerString(notesBy.map((n) => ({ ...n, channel: 0 })))).toBe(false);
    expect(classifyPart({ name: 'Untitled', program: null, role: 'OTHER', notes: notesBy as never })).toMatchObject({ instrument: 'guitar', perStringChannels: true });
  });
  it('a drum timeline: every note is its kit piece; unknown notes left out', () => {
    const tl = instrumentTimeline(song(), 'test.mid', 'drums');
    expect(tl.meta.instrument).toBe('drums');
    const pitches = tl.notes.map((n) => n.pitch);
    expect(pitches).not.toContain(40); // the second snare note → 38
    expect(pitches).not.toContain(60);
    expect(pitches.filter((p) => p === LANE_NOTE.snare)).toHaveLength(3);
    expect(tl.notes).toHaveLength(8);
  });
  it('a guitar timeline: the guitar part; with a MIDI guitar the channels are the strings', () => {
    const tl = instrumentTimeline(song(), 'test.mid', 'guitar');
    expect(tl.notes.map((n) => n.pitch)).toEqual([52, 55, 59, 64, 52, 55, 59, 64]);
    const f = fingerGuitar(tl.notes);
    for (const n of tl.notes) expect(TUNING[f.get(n.id)!.string] + f.get(n.id)!.fret).toBe(n.pitch);

    const midiGtr = instrumentTimeline(song(perString), 'test.mid', 'guitar');
    const mine = midiGtr.notes.filter((n) => n.channel !== undefined);
    expect(mine).toHaveLength(18);
    const fm = fingerGuitar(mine);
    // E-string notes (channel 0) read back as string 0, frets 0, 3, 5 — even where another string could play them
    expect(mine.filter((n) => n.channel === 0).map((n) => [fm.get(n.id)!.string, fm.get(n.id)!.fret])).toEqual([[0, 0], [0, 3], [0, 5]]);
    expect(mine.filter((n) => n.channel === 3).map((n) => fm.get(n.id)!.string)).toEqual([3, 3, 3]);
  });
  it('no guitar part: the melody, moved onto the neck only if needed', () => {
    const tracks: TickTrack[] = [{ name: 'Piano', channel: 0, program: 0, notes: notes([96, 98, 100]) }];
    const bytes = writeMultiTrackSmf({ ppq: q, tempos: [{ tick: 0, usPerBeat: 500000 }], timeSig: [4, 4], title: 'T', tracks });
    const tl = instrumentTimeline(bytes, 't.mid', 'guitar');
    expect(tl.notes.map((n) => n.pitch)).toEqual([72, 74, 76]); // two octaves down, on the neck (top = high e, fret 15)
    expect(() => instrumentTimeline(bytes, 't.mid', 'drums')).toThrow(/No matching part/);
  });
});

describe('pitch bends (MIDI guitar bends and slides)', () => {
  // one track, channel 3: bend range ±12 by RPN 0, a G string note (55), bent up +6 then back
  const vlq = (n: number) => (n < 128 ? [n] : [0x80 | (n >> 7), n & 0x7f]);
  const ev = (dt: number, ...b: number[]) => [...vlq(dt), ...b];
  const bend = (semis: number, range: number) => {
    const v = Math.round((semis / range) * 8192) + 8192;
    return [v & 0x7f, (v >> 7) & 0x7f];
  };
  const body = [
    ...ev(0, 0xb3, 101, 0), ...ev(0, 0xb3, 100, 0), ...ev(0, 0xb3, 6, 12), // RPN 0 = ±12 semitones
    ...ev(0, 0xc3, 26),
    ...ev(0, 0x93, 55, 90),
    ...ev(120, 0xe3, ...bend(3, 12)),
    ...ev(120, 0xe3, ...bend(6, 12)),
    ...ev(120, 0xe3, ...bend(0, 12)),
    ...ev(120, 0x83, 55, 0),
    ...ev(0, 0x93, 57, 90), ...ev(240, 0x83, 57, 0), // no bend: no bends field
    ...ev(0, 0xff, 0x2f, 0),
  ];
  const smf = new Uint8Array([
    ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0],
    ...[0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length], // body < 256 bytes
    ...body,
  ]);
  it('reads the bend range and the bends while a note sounds', () => {
    const tl = instrumentTimeline(smf, 'bend.mid', 'guitar');
    const [bent, plain] = tl.notes;
    expect(bent.pitch).toBe(55);
    expect(bent.bends?.map((b) => b.semitones)).toEqual([3, 6, 0]);
    expect(bent.bends![0].t).toBeCloseTo(0.125, 3); // 120 ticks at 480 / beat, 120 BPM
    expect(plain.bends).toBeUndefined();
  });
});
