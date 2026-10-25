import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { LYRIC_PPQ, editLineText, karaokeAt, lrcToTrack, moveLineToBar, parseLrc, removeLine, shiftTrack, tapLine, textToTrack, tickClock, trackToLrc } from './lyrics';

type Tl = { beats: { t: number; bar: number; beat: number }[]; meta: { bpm: number; timeSig: number[] }; notes: { id: number; start: number }[] };
const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8')) as Tl;

/** the same beat grid at half speed (what steady-tempo / slower practice does to beat times) */
const slower = (t: Tl, k = 2): Tl => ({ ...t, beats: t.beats.map((b) => ({ ...b, t: b.t * k })), meta: { ...t.meta, bpm: t.meta.bpm / k } });

describe('LRC parser (C6.2)', () => {
  it('reads timestamps, metadata, blank lines, BOM and CRLF', () => {
    const f = parseLrc('﻿[ti:Jana Gana Mana]\r\n[ar:Tagore]\r\n\r\n[00:19.20]Jana gana mana\r\n[00:24.5]adhinayaka\r\n[01:02]jaya he\r\nno stamp here\r\n');
    expect(f.meta).toMatchObject({ title: 'Jana Gana Mana', artist: 'Tagore', offsetMs: 0 });
    expect(f.lines.map((l) => [l.time, l.text])).toEqual([
      [19.2, 'Jana gana mana'],
      [24.5, 'adhinayaka'],
      [62, 'jaya he'],
    ]);
    expect(f.warnings).toEqual(['line 7: no timestamp, skipped']);
  });

  it('a line with several timestamps repeats (chorus), output sorted by time', () => {
    const f = parseLrc('[00:30.00][00:10.00]chorus line\n[00:20.00]verse');
    expect(f.lines.map((l) => [l.time, l.text])).toEqual([
      [10, 'chorus line'],
      [20, 'verse'],
      [30, 'chorus line'],
    ]);
  });

  it('offset tag: positive shows lyrics earlier, negative later, never before zero', () => {
    expect(parseLrc('[offset:+500]\n[00:10.00]a').lines[0].time).toBeCloseTo(9.5, 6);
    expect(parseLrc('[offset:-250]\n[00:10.00]a').lines[0].time).toBeCloseTo(10.25, 6);
    expect(parseLrc('[offset:2000]\n[00:01.00]a').lines[0].time).toBe(0);
    expect(parseLrc('[offset:abc]\n[00:01.00]a').warnings[0]).toContain('not a number');
  });

  it('fraction formats: .x, .xx, .xxx and :xx', () => {
    const f = parseLrc('[00:01.5]a\n[00:02.25]b\n[00:03.125]c\n[00:04:50]d');
    expect(f.lines.map((l) => l.time)).toEqual([1.5, 2.25, 3.125, 4.5]);
  });

  it('enhanced LRC word timings', () => {
    const f = parseLrc('[00:10.00]<00:10.00>Jana <00:10.60>gana <00:11.20>mana');
    expect(f.lines[0].text).toBe('Jana gana mana');
    expect(f.lines[0].words).toEqual([
      { time: 10, text: 'Jana' },
      { time: 10.6, text: 'gana' },
      { time: 11.2, text: 'mana' },
    ]);
  });
});

describe('lyric track in ticks', () => {
  it('alignment survives a tempo change: each line stays on its beat', () => {
    const t = lrcToTrack(parseLrc('[00:19.20]Jana gana mana\n[00:31.20]Punjaba Sindhu'), tl, true);
    const orig = tickClock(tl);
    const half = tickClock(slower(tl));
    for (const l of t.lines) {
      const sOrig = orig.toSeconds(l.tick);
      const sHalf = half.toSeconds(l.tick);
      expect(sHalf).toBeCloseTo(sOrig * 2, 3); // same beat, twice the time at half speed
    }
    // tick 0 is bar 1 beat 1 in both grids
    expect(orig.barOf(t.lines[0].tick)).toBe(half.barOf(t.lines[0].tick));
  });

  it('seconds → ticks → seconds round-trips within a millisecond', () => {
    const c = tickClock(tl);
    fc.assert(fc.property(fc.double({ min: 0, max: 80, noNaN: true }), (s) => Math.abs(c.toSeconds(c.toTick(s)) - s) < 0.002));
  });

  it('lyric edits never move a note (the note list is untouched by every edit)', () => {
    const before = JSON.stringify(tl.notes);
    let t = textToTrack('Jana gana mana\nadhinayaka jaya he\nBharata bhagya vidhata', tl, 9, true);
    t = moveLineToBar(t, t.lines[1].id, 12, tl);
    t = shiftTrack(t, LYRIC_PPQ / 2);
    t = editLineText(t, t.lines[0].id, 'Jana-gana-mana');
    t = tapLine(t, 2, 40, tl).track;
    t = removeLine(t, t.lines[0].id);
    expect(JSON.stringify(tl.notes)).toBe(before);
    expect(t.lines).toHaveLength(2);
  });

  it('drag a line onto a bar: it starts on that bar’s first beat, words keep their spacing', () => {
    const t0 = lrcToTrack(parseLrc('[00:19.20]<00:19.20>Jana <00:19.80>gana'), tl, true);
    const gap = t0.lines[0].words![1].tick - t0.lines[0].words![0].tick;
    const t = moveLineToBar(t0, t0.lines[0].id, 14, tl);
    expect(t.lines[0].tick).toBe(tickClock(tl).barTick(14));
    expect(t.lines[0].words![1].tick - t.lines[0].words![0].tick).toBe(gap);
  });

  it('tap-to-sync stamps the next line and never reorders lines', () => {
    let t = textToTrack('one\ntwo\nthree', tl, 20, true);
    let r = tapLine(t, 0, 19.2, tl);
    t = r.track;
    r = tapLine(t, r.next, 10, tl); // a tap before the previous line
    expect(r.next).toBe(2);
    expect(r.track.lines.map((l) => l.text)).toEqual(['one', 'two', 'three']);
    expect(r.track.lines[1].tick).toBeGreaterThan(r.track.lines[0].tick);
  });

  it('karaoke: current line, next line, word and progress; a line clears after 4 bars of silence', () => {
    const t = lrcToTrack(parseLrc('[00:19.20]<00:19.20>Jana <00:19.80>gana <00:20.40>mana\n[00:31.20]Punjaba Sindhu'), tl, true);
    expect(karaokeAt(t, tl, 10).line).toBeUndefined();
    const k = karaokeAt(t, tl, 19.9);
    expect(k.line?.text).toBe('Jana gana mana');
    expect(k.next?.text).toBe('Punjaba Sindhu');
    expect(k.word).toBe(1);
    expect(k.progress).toBeGreaterThan(0);
    expect(karaokeAt(t, tl, 31.3).line?.text).toBe('Punjaba Sindhu');
  });

  it('exports back to LRC that parses to the same lines', () => {
    const t = lrcToTrack(parseLrc('[ti:Anthem]\n[00:19.20]Jana gana mana\n[00:24.00]<00:24.00>adhi <00:24.60>nayaka'), tl, true);
    const again = parseLrc(trackToLrc(t, tl));
    expect(again.meta.title).toBe('Anthem');
    expect(again.lines.map((l) => l.text)).toEqual(['Jana gana mana', 'adhi nayaka']);
    expect(again.lines[0].time).toBeCloseTo(19.2, 2);
    expect(again.lines[1].words?.[1].time).toBeCloseTo(24.6, 2);
  });
});
