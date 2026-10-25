import { describe, expect, it } from 'vitest';
import { chordLabel, chordPcs, colour, diatonic, parseChord, reharm, romanOf, simplify, type CompChord, type KeyInfo } from './theory';
import { asciiTab, bestShape, chordShapes, leadTab, patternById, shapeFits, shapeText, sounding, strumBar, TUNING, MAX_FRET } from './guitar';
import { drumBar, FILLS, GM_KIT, grooveById, groovesFor, groovesForRole, laneOf, LANE_NOTE, toggleStep } from './drums';
import { barClock, compose, compositionText, defaultPlans, exportComposition, nameSections } from './compose';
import { parseSmf } from './smf-parser';

const C: KeyInfo = { tonicPc: 0, mode: 'major' };
const Am: KeyInfo = { tonicPc: 9, mode: 'minor' };

describe('theory', () => {
  it('names, spells and numbers chords in a key', () => {
    expect(chordLabel({ root: 9, quality: 'min', ext: 'm7' })).toBe('Am7');
    expect(chordLabel({ root: 10, quality: 'maj' }, { tonicPc: 5, mode: 'major' })).toBe('B♭');
    expect(chordLabel({ root: 7, quality: 'maj', ext: 'sus4' })).toBe('Gsus4');
    expect(romanOf({ root: 7, quality: 'maj', ext: '7' }, C)).toBe('V7');
    expect(romanOf({ root: 2, quality: 'min' }, C)).toBe('ii');
    expect(romanOf({ root: 11, quality: 'dim' }, C)).toBe('vii°');
    expect(diatonic(Am, 4)).toEqual({ root: 4, quality: 'min' });
    expect(chordPcs({ root: 0, quality: 'maj', ext: 'maj7' })).toEqual([0, 4, 7, 11]);
  });
  it('parses chord names back', () => {
    for (const s of ['C', 'Am7', 'F#maj7', 'A#sus4', 'Dadd9', 'Bdim', 'E7', 'G6'])
      expect(chordLabel(parseChord(s)!).replace('♯', '#').replace('♭', 'b')).toBe(s);
    expect(parseChord('Bbsus4')).toEqual({ root: 10, quality: 'maj', ext: 'sus4' });
    expect(parseChord('H7')).toBeNull();
  });
  it('simplifies, colours by function and re-harmonises keeping the melody', () => {
    expect(simplify({ root: 11, quality: 'dim' })).toEqual({ root: 11, quality: 'min' });
    expect(colour({ root: 7, quality: 'maj' }, C).ext).toBe('7');
    expect(colour({ root: 7, quality: 'maj' }, C, true).ext).toBe('sus4');
    expect(colour({ root: 0, quality: 'maj' }, C).ext).toBe('maj7');
    // melody E–G over C: Am (A C E) or Em (E G B) share notes; the substitute keeps ≥ 2/3 of the fit
    const r = reharm({ root: 0, quality: 'maj' }, C, [4, 7, 4]);
    expect([9, 4]).toContain(r.root);
    expect(r.root).not.toBe(0);
    // a chord outside the key (Em in D-flat): the D-flat chord that fits the melody (F, A-flat → D♭ or Fm)
    const db: KeyInfo = { tonicPc: 1, mode: 'major' };
    const out = reharm({ root: 4, quality: 'min' }, db, [5, 8, 5, 1]);
    expect(out).toEqual({ root: 1, quality: 'maj' });
  });
});

describe('guitar', () => {
  const qualities: CompChord[] = [];
  for (let root = 0; root < 12; root++)
    for (const [quality, ext] of [['maj', ''], ['min', ''], ['maj', '7'], ['min', 'm7'], ['maj', 'maj7'], ['maj', 'sus4'], ['maj', 'sus2'], ['maj', 'add9'], ['dim', '']] as const)
      qualities.push({ root, quality, ext });

  it('has a correct, playable shape for every chord in all 12 keys', () => {
    for (const c of qualities) {
      const s = chordShapes(c);
      expect(s.length, chordLabel(c)).toBeGreaterThan(0);
      for (const x of s) {
        expect(shapeFits(x.frets, c), `${chordLabel(c)} ${shapeText(x)}`).toBe(true);
        expect(Math.max(...x.frets)).toBeLessThanOrEqual(MAX_FRET);
        const fretted = x.frets.filter((f) => f > 0);
        if (fretted.length) expect(Math.max(...fretted) - Math.min(...fretted), shapeText(x)).toBeLessThanOrEqual(4);
      }
    }
  });
  it('prefers the familiar open chords', () => {
    expect(shapeText(bestShape({ root: 0, quality: 'maj' }))).toBe('x32010');
    expect(shapeText(bestShape({ root: 7, quality: 'maj' }))).toBe('320003');
    expect(shapeText(bestShape({ root: 9, quality: 'min' }))).toBe('x02210');
    expect(shapeText(bestShape({ root: 4, quality: 'min' }))).toBe('022000');
    const f = bestShape({ root: 5, quality: 'maj' });
    expect(shapeText(f)).toBe('133211');
    expect(f.barre?.fret).toBe(1);
  });
  it('lays a melody on the neck with little hand movement and the right pitches', () => {
    // a C major scale up and down, quarter notes
    const pitches = [60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60];
    const tab = leadTab(pitches.map((p, i) => ({ tick: i * 480, dur: 450, pitch: p, velocity: 80 })));
    expect(tab).toHaveLength(pitches.length);
    for (const n of tab) expect(TUNING[n.string] + n.fret).toBe(n.pitch);
    const hand = tab.filter((n) => n.fret > 0).map((n) => n.fret);
    expect(Math.max(...hand) - Math.min(...hand)).toBeLessThanOrEqual(5); // one position, no sliding up a string
  });
  it('strums the shape: downs low → high, ups the top strings, fingerpicking alternates the bass', () => {
    const g = bestShape({ root: 7, quality: 'maj' });
    const pop = strumBar(g, patternById('pop', 4), 0, 480);
    const downs = pop.filter((n) => n.tick < 60);
    expect(downs.map((n) => n.string)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const n of pop) expect(sounding(g.frets)).toContain(n.pitch);
    const travis = strumBar(g, patternById('travis', 4), 0, 480);
    expect(travis.filter((_, i) => i % 2 === 0).map((n) => n.string)).toEqual([0, 1, 0, 1]);
  });
  it('writes text tab with chord names and strum arrows', () => {
    const g = bestShape({ root: 0, quality: 'maj' });
    const notes = strumBar(g, patternById('downs', 4), 0, 480);
    const t = asciiTab(notes, [{ bar: 1, tick: 0, beats: 4, chord: 'C', strum: patternById('downs', 4).steps }], 480);
    const lines = t.split('\n');
    expect(lines[0].trim()).toBe('C');
    expect(lines[1].startsWith('e|0--')).toBe(true);
    expect(lines[2].startsWith('B|1--')).toBe(true);
    expect(lines[5].startsWith('A|3--')).toBe(true);
    expect(lines[6].startsWith('E|---')).toBe(true);
    expect(lines[7]).toMatch(/D\s+D\s+D\s+D/);
  });
});

describe('drums', () => {
  it('knows which General MIDI note is which drum', () => {
    expect(laneOf(36)).toBe('kick');
    expect(laneOf(38)).toBe('snare');
    expect(laneOf(42)).toBe('hatClosed');
    expect(laneOf(49)).toBe('crash');
    expect(laneOf(51)).toBe('ride');
    expect(laneOf(60)).toBeNull();
    for (const [note, lane] of Object.entries(GM_KIT)) expect(laneOf(LANE_NOTE[lane]), note).toBe(lane);
  });
  it('every groove and fill fits its bar', () => {
    for (const beats of [3, 4]) for (const g of groovesFor(beats)) for (const s of Object.values(g.lanes)) expect(s!.length, g.id).toBe(g.beats * g.perBeat);
    for (const f of FILLS) for (const s of Object.values(f.lanes)) expect(s!.length, f.id).toBe(f.beats === 0 ? 16 : f.beats * 4);
    expect(groovesFor(5).length).toBeGreaterThan(0);
    expect(groovesForRole('chorus', 4)[0].roles).toContain('chorus');
  });
  it('a fill replaces the end of the bar and a crash opens a section', () => {
    const basic = grooveById('basic', 4);
    const plain = drumBar(basic, 0, 480);
    expect(plain.filter((h) => h.lane === 'snare').map((h) => h.tick)).toEqual([480, 1440]);
    const filled = drumBar(basic, 0, 480, { fill: FILLS.find((f) => f.id === 'toms'), crash: true });
    expect(filled.some((h) => h.lane === 'tomLow' && h.tick >= 1440)).toBe(true);
    expect(filled.some((h) => h.lane === 'snare' && h.tick === 1440)).toBe(true); // the fill's first hit
    expect(filled.filter((h) => h.tick >= 1440 && h.lane === 'hatClosed')).toHaveLength(0);
    expect(filled.find((h) => h.tick === 0 && h.lane === 'crash')).toBeTruthy();
    expect(filled.find((h) => h.tick === 0 && h.lane === 'hatClosed')).toBeFalsy();
  });
  it('the grid edits one cell at a time', () => {
    const g = toggleStep(grooveById('basic', 4), 'kick', 4);
    expect(g.lanes.kick![4]).toBe('o');
    expect(toggleStep(toggleStep(toggleStep(g, 'kick', 4), 'kick', 4), 'kick', 4).lanes.kick![4]).toBe('-');
    expect(g.name).toMatch(/edited/);
  });
});

const sec = (label: string, startBar: number, endBar: number) => ({ label, startBar, endBar });

describe('naming sections', () => {
  it('verse / chorus / bridge from repeats, position and how much is played', () => {
    const s = [sec('A', 1, 8), sec('B', 9, 16), sec('A', 17, 24), sec('B', 25, 32), sec('C', 33, 40), sec('B', 41, 48)];
    const energy = new Map<number, number>();
    for (let b = 1; b <= 48; b++) energy.set(b, s.find((x) => b >= x.startBar && b <= x.endBar)!.label === 'B' ? 0.9 : 0.5);
    const named = nameSections(s, energy);
    expect(named.map((x) => x.name)).toEqual(['Verse 1', 'Chorus 1', 'Verse 2', 'Chorus 2', 'Bridge', 'Chorus 3']);
    expect(named[1].confidence).toBeGreaterThan(named[4].confidence);
  });
  it('intro, pre-chorus and outro', () => {
    const s = [sec('A', 1, 4), sec('B', 5, 12), sec('C', 13, 16), sec('D', 17, 24), sec('B', 25, 32), sec('C', 33, 36), sec('D', 37, 44), sec('E', 45, 48)];
    const energy = new Map<number, number>();
    for (let b = 1; b <= 48; b++) energy.set(b, s.find((x) => b >= x.startBar && b <= x.endBar)!.label === 'D' ? 1 : 0.5);
    expect(nameSections(s, energy).map((x) => x.role)).toEqual(['intro', 'verse', 'pre-chorus', 'chorus', 'verse', 'pre-chorus', 'chorus', 'outro']);
  });
  it('a short letter only at both ends is intro and outro; the learner can rename', () => {
    const s = [sec('A', 1, 2), sec('B', 3, 10), sec('B', 11, 18), sec('A', 19, 20)];
    const named = nameSections(s);
    expect(named.map((x) => x.role)).toEqual(['intro', 'verse', 'verse', 'outro']);
    const mine = nameSections(s, undefined, [undefined, 'verse', 'chorus']);
    expect(mine[2]).toMatchObject({ role: 'chorus', name: 'Chorus', confidence: 1, why: 'set by you' });
    expect(nameSections([sec('A', 1, 16)])[0].name).toBe('Verse');
  });
});

describe('composer', () => {
  // 8 bars at 100 BPM (2.4 s a bar) with a pickup-free I–V–vi–IV twice; the melody plays chord tones
  const bars = Array.from({ length: 8 }, (_, i) => ({ bar: i + 1, start: i * 2.4, end: (i + 1) * 2.4 }));
  const prog = [0, 7, 9, 5];
  const chords = bars.map((b, i) => ({ bar: b.bar, chord: { root: prog[i % 4], quality: (prog[i % 4] === 9 ? 'min' : 'maj') as 'maj' | 'min' } }));
  const melody = bars.flatMap((b, i) => [0, 1, 2, 3].map((k) => ({ pitch: 60 + chordPcs(chords[i].chord)[k % 3], start: b.start + k * 0.6, end: b.start + k * 0.6 + 0.5, velocity: i >= 4 ? 100 : 70 })));
  const sections = nameSections([sec('A', 1, 4), sec('B', 5, 8)]);
  const input = { bars, chords, key: C, meter: [4, 4] as [number, number], sections, plans: defaultPlans(sections, 4), melody };

  it('maps seconds to the bar grid and back', () => {
    const k = barClock([{ bar: 1, start: 0, end: 2 }, { bar: 2, start: 2, end: 5 }], 4);
    expect(k.toTick(1)).toBe(960);
    expect(k.toTick(3.5)).toBe(1920 + 960);
    expect(k.toSec(1920 + 960)).toBeCloseTo(3.5);
    expect(k.tempos()).toEqual([{ tick: 0, usPerBeat: 500000 }, { tick: 1920, usPerBeat: 750000 }]);
  });
  it('writes every part on the grid, deterministic, with shapes for every chord', () => {
    const a = compose(input);
    expect(compose(input)).toEqual(a);
    expect(a.bars.map((b) => b.label)).toEqual(['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F']);
    expect(a.bars.map((b) => b.roman).slice(0, 4)).toEqual(['I', 'V', 'vi', 'IV']);
    expect(Object.keys(a.shapes).sort()).toEqual(['Am', 'C', 'F', 'G']);
    expect(a.parts.rhythm.length).toBeGreaterThan(0);
    expect(a.parts.bass.every((n) => n.pitch >= 28 && n.pitch <= 55)).toBe(true);
    expect(a.parts.drums.some((h) => h.lane === 'kick')).toBe(true);
    // the melody's first note sits on bar 1 beat 1; its bar-5 note on tick 4 bars in
    expect(a.melody[0].tick).toBe(0);
    expect(a.melody[16].tick).toBe(4 * 1920);
  });
  it('chord modes change the chart; colour adds 7ths', () => {
    const plans = input.plans.map((p) => ({ ...p, chordMode: 'colour' as const }));
    const c = compose({ ...input, plans });
    expect(c.bars.slice(0, 4).map((b) => b.label)).toEqual(['Cmaj7', 'G7', 'Am7', 'Fmaj7']);
  });
  it('exports a MIDI file that reads back with all its tracks, and a text sheet', () => {
    const a = compose(input);
    const smf = parseSmf(exportComposition(a, bars, 'Test', [4, 4]));
    const names = smf.tracks.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['Melody', 'Rhythm guitar (generated)', 'Bass (generated)', 'Drums (generated)']));
    const text = compositionText({ title: 'Test', bpm: 100, key: 'C major', meter: [4, 4], grid: 'estimate' }, a, sections, C);
    expect(text).toContain('[Intro]');
    expect(text).toContain('x32010');
    expect(text).toContain('found from the playing');
    expect(text).toMatch(/e\|/);
  });
});
