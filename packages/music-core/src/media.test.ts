import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { addSegment, anchorAt, gridBeats, gridFromTaps, mediaTypeOf, removeSegment, segmentRanges, snapToGrid, tapTempo, toMediaTime, toSongTime, twoAnchors, waveformPeaks } from './media';

describe('media (C6.4)', () => {
  it('waveform: duration = samples / rate; peaks follow the signal', () => {
    const sr = 48000;
    const ch = new Float32Array(sr * 3);
    for (let i = 0; i < ch.length; i++) ch[i] = i < sr ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr) : 0; // 1 s tone then silence
    const w = waveformPeaks([ch], sr, 300);
    expect(w.duration).toBe(3);
    expect(w.peaks).toHaveLength(300);
    expect(w.peaks[10][1]).toBeCloseTo(0.5, 2);
    expect(w.peaks[250]).toEqual([0, 0]);
    expect(waveformPeaks([new Float32Array(10)], 10, 300).peaks).toHaveLength(10);
  });

  it('tap tempo: even taps give the tempo and phase; one sloppy or missed tap is tolerated', () => {
    const spb = 60 / 96;
    const taps = Array.from({ length: 8 }, (_, i) => 1.3 + i * spb);
    const t = tapTempo(taps)!;
    expect(t.bpm).toBeCloseTo(96, 3);
    expect(t.phase).toBeCloseTo(1.3, 3);
    expect(t.confidence).toBeGreaterThan(0.95);
    const sloppy = taps.map((x, i) => x + (i === 3 ? 0.04 : 0)).filter((_, i) => i !== 5); // one late, one missed
    expect(tapTempo(sloppy)!.bpm).toBeCloseTo(96, 0);
    expect(tapTempo([1, 2, 3])).toBeNull();
  });

  it('a grid from taps puts bar 1 on the chosen downbeat, numbered like a timeline', () => {
    const t = tapTempo([0.5, 1.0, 1.5, 2.0, 2.5])!; // 120 BPM
    const g = gridFromTaps(t, 1.02, [4, 4]);
    expect(g.firstDownbeat).toBeCloseTo(1, 6);
    const beats = gridBeats(g, 4);
    expect(beats[0]).toEqual({ t: 0, bar: 0, beat: 3 }); // a pickup before bar 1
    expect(beats.find((b) => b.bar === 1 && b.beat === 1)!.t).toBeCloseTo(1, 6);
    expect(beats.find((b) => b.bar === 2 && b.beat === 1)!.t).toBeCloseTo(3, 6);
    expect(snapToGrid(2.6, g)).toBeCloseTo(2.5, 6);
    expect(snapToGrid(2.6, g, true)).toBeCloseTo(3, 6);
  });

  it('manual segments stay sorted, auto-labelled, and cover the recording', () => {
    let s = addSegment([], 0);
    s = addSegment(s, 12.4);
    s = addSegment(s, 5.1, 'Verse');
    s = addSegment(s, 5.12); // same boundary
    expect(s.map((x) => x.label)).toEqual(['A', 'Verse', 'B']);
    expect(segmentRanges(s, 20)).toEqual([
      { label: 'A', start: 0, end: 5.1 },
      { label: 'Verse', start: 5.1, end: 12.4 },
      { label: 'B', start: 12.4, end: 20 },
    ]);
    expect(removeSegment(s, 5.1)).toHaveLength(2);
  });

  it('alignment: media ↔ song time round-trips; anchors fix offset and rate', () => {
    fc.assert(
      fc.property(fc.double({ min: -10, max: 10, noNaN: true }), fc.double({ min: 0.5, max: 2, noNaN: true }), fc.double({ min: 0, max: 300, noNaN: true }), (offset, rate, m) => {
        const a = { songId: 's', offset, rate };
        return Math.abs(toMediaTime(a, toSongTime(a, m)) - m) < 1e-9;
      }),
    );
    const a = anchorAt({ songId: 's', offset: 0, rate: 1 }, 7.5, 19.2); // song's first note heard at 7.5 s
    expect(toSongTime(a, 7.5)).toBeCloseTo(19.2, 9);
    const b = twoAnchors('s', 7.5, 19.2, 77.5, 84)!; // the recording is slower than the MIDI
    expect(b.rate).toBeCloseTo(64.8 / 70, 9);
    expect(toSongTime(b, 77.5)).toBeCloseTo(84, 9);
    expect(twoAnchors('s', 1, 1, 1.1, 2)).toBeNull();
  });

  it('accepts mp3, wav, m4a and mp4 by type or extension', () => {
    expect(mediaTypeOf('a.mp3')).toBe('audio/mpeg');
    expect(mediaTypeOf('a.WAV')).toBe('audio/wav');
    expect(mediaTypeOf('a.m4a')).toBe('audio/mp4');
    expect(mediaTypeOf('clip.mp4')).toBe('video/mp4');
    expect(mediaTypeOf('x', 'audio/x-m4a')).toBe('audio/x-m4a');
    expect(mediaTypeOf('notes.mid')).toBeNull();
  });
});
