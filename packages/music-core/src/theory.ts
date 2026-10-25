/**
 * Chord theory for the composer (plan C6.3b): chords with extensions, names, roman numerals in a
 * key, and the chord "options" a section can use — as played, simplified, with colour (7ths, add9,
 * sus) or re-harmonised (diatonic substitutes). All pure and deterministic.
 */

export type Quality = 'maj' | 'min' | 'dim';
export type Ext = '' | '7' | 'maj7' | 'm7' | 'sus2' | 'sus4' | 'add9' | '6' | 'm6';

export interface CompChord {
  root: number;
  quality: Quality;
  ext?: Ext;
}

export interface KeyInfo {
  tonicPc: number;
  mode: 'major' | 'minor';
}

const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const FLAT_MAJOR_TONICS = new Set([5, 10, 3, 8, 1, 6]); // F B♭ E♭ A♭ D♭ G♭
/** whether a key is written with flats (relative major decides for minor keys) */
export const usesFlats = (k: KeyInfo) => FLAT_MAJOR_TONICS.has(k.mode === 'major' ? k.tonicPc : (k.tonicPc + 3) % 12);

export function pcName(pc: number, k?: KeyInfo): string {
  return (k && usesFlats(k) ? FLAT : SHARP)[((pc % 12) + 12) % 12];
}

/** "C", "Am7", "Fmaj7", "Gsus4", "Bdim", "Dadd9" */
export function chordLabel(c: CompChord, k?: KeyInfo): string {
  const r = pcName(c.root, k);
  const ext = c.ext ?? '';
  if (c.quality === 'dim') return `${r}dim${ext === '7' ? '7' : ''}`;
  if (ext === 'sus2' || ext === 'sus4' || ext === 'add9' || ext === '7' || ext === 'maj7' || ext === '6') return c.quality === 'min' && ext === '7' ? `${r}m7` : `${r}${c.quality === 'min' && ext !== 'sus2' && ext !== 'sus4' ? 'm' : ''}${ext}`;
  if (ext === 'm7' || ext === 'm6') return `${r}${ext}`;
  return `${r}${c.quality === 'min' ? 'm' : ''}`;
}

/** pitch classes of a chord (root first) */
export function chordPcs(c: CompChord): number[] {
  const r = c.root;
  const third = c.quality === 'maj' ? 4 : 3;
  const fifth = c.quality === 'dim' ? 6 : 7;
  let tones = [0, third, fifth];
  switch (c.ext) {
    case 'sus2':
      tones = [0, 2, 7];
      break;
    case 'sus4':
      tones = [0, 5, 7];
      break;
    case '7':
      tones = c.quality === 'dim' ? [0, 3, 6, 9] : [0, third, fifth, 10];
      break;
    case 'maj7':
      tones = [0, third, fifth, 11];
      break;
    case 'm7':
      tones = [0, 3, 7, 10];
      break;
    case 'add9':
      tones = [0, third, fifth, 2];
      break;
    case '6':
      tones = [0, 4, 7, 9];
      break;
    case 'm6':
      tones = [0, 3, 7, 9];
      break;
  }
  return tones.map((t) => (r + t) % 12);
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** scale degree (0–6) of a chord root in a key, or null if it is outside the scale */
export function degreeOf(c: Pick<CompChord, 'root'>, k: KeyInfo): number | null {
  const iv = (((c.root - k.tonicPc) % 12) + 12) % 12;
  const scale = k.mode === 'major' ? MAJOR_SCALE : MINOR_SCALE;
  const d = scale.indexOf(iv);
  if (d >= 0) return d;
  if (k.mode === 'minor' && iv === 11) return 6; // raised 7th (harmonic minor V/vii)
  return null;
}

export function romanOf(c: CompChord, k: KeyInfo): string {
  const d = degreeOf(c, k);
  if (d === null) return '?';
  const base = c.quality === 'maj' ? ROMAN[d] : ROMAN[d].toLowerCase();
  return base + (c.quality === 'dim' ? '°' : '') + (c.ext ? (c.ext === 'm7' ? '7' : c.ext === 'm6' ? '6' : c.ext) : '');
}

/** the diatonic triad on a degree of the key */
export function diatonic(k: KeyInfo, degree: number): CompChord {
  const scale = k.mode === 'major' ? MAJOR_SCALE : MINOR_SCALE;
  const d = ((degree % 7) + 7) % 7;
  const root = (k.tonicPc + scale[d]) % 12;
  const third = (scale[(d + 2) % 7] - scale[d] + 12) % 12;
  const fifth = (scale[(d + 4) % 7] - scale[d] + 12) % 12;
  const quality: Quality = fifth === 6 ? 'dim' : third === 4 ? 'maj' : 'min';
  return { root, quality };
}

// ------------------------------------------------------------------ chord options

export type ChordMode = 'played' | 'simple' | 'colour' | 'reharm';

export const CHORD_MODES: Record<ChordMode, { label: string; hint: string }> = {
  played: { label: 'As played', hint: 'the chords found in your playing' },
  simple: { label: 'Simple', hint: 'plain major / minor chords, easiest to play' },
  colour: { label: 'Colour', hint: '7ths, add9 and sus chords for a richer sound' },
  reharm: { label: 'Re-harmonised', hint: 'different chords that still fit the melody' },
};

/** a simpler chord: triads only, a diminished chord becomes the minor chord on its root */
export function simplify(c: CompChord): CompChord {
  return { root: c.root, quality: c.quality === 'dim' ? 'min' : c.quality };
}

/** add colour by function in the key: Imaj7/add9, ii m7, IV maj7, V7 (sus4 at section ends), vi m7 */
export function colour(c: CompChord, k: KeyInfo, atSectionEnd = false): CompChord {
  const d = degreeOf(c, k);
  const s = simplify(c);
  if (d === null) return s;
  if (k.mode === 'major') {
    if (d === 0) return { ...s, ext: atSectionEnd ? 'add9' : 'maj7' };
    if (d === 1 || d === 2 || d === 5) return { ...s, ext: 'm7' };
    if (d === 3) return { ...s, ext: 'maj7' };
    if (d === 4) return { ...s, ext: atSectionEnd ? 'sus4' : '7' };
    return s;
  }
  if (d === 0) return { ...s, ext: 'm7' };
  if (d === 3) return { ...s, ext: 'm7' };
  if (d === 4 || d === 6) return { ...s, quality: 'maj', ext: '7' };
  if (d === 5 || d === 2) return { ...s, ext: 'maj7' };
  return s;
}

/**
 * Re-harmonise one chord, keeping the melody notes of its bar consonant: try diatonic substitutes
 * (I↔vi↔iii, IV↔ii, V↔vii°/iii) and pick the one sharing the most melody pitch classes.
 */
export function reharm(c: CompChord, k: KeyInfo, melodyPcs: number[], variant = 0): CompChord {
  const d = degreeOf(c, k);
  if (d === null) {
    // a chord outside the key (e.g. an accompaniment in another key): the key's own chord that
    // fits the bar's melody best; ties go to I, then V, IV, vi, ii, iii
    if (!melodyPcs.length) return simplify(c);
    const order = [0, 4, 3, 5, 1, 2];
    const fitOf = (x: CompChord) => melodyPcs.filter((p) => chordPcs(x).includes(p)).length;
    return order.map((deg) => diatonic(k, deg)).reduce((best, x) => (fitOf(x) > fitOf(best) ? x : best));
  }
  const subs: Record<number, number[]> = k.mode === 'major' ? { 0: [5, 2], 1: [3], 2: [0, 4], 3: [1, 5], 4: [2, 6], 5: [0, 3], 6: [4] } : { 0: [2, 5], 1: [3], 2: [0, 5], 3: [1, 5], 4: [6], 5: [3, 0], 6: [4] };
  const options = (subs[d] ?? []).map((x) => diatonic(k, x)).filter((x) => x.quality !== 'dim');
  if (!options.length) return simplify(c);
  const fit = (x: CompChord) => melodyPcs.filter((p) => chordPcs(x).includes(p)).length;
  const ranked = options.map((x, i) => ({ x, s: fit(x) - i * 0.01 })).sort((a, b) => b.s - a.s);
  const keep = fit(simplify(c));
  // only substitute where the melody still fits at least as well as two-thirds of the original
  const pick = ranked[variant % ranked.length];
  return pick.s >= keep * 0.66 ? pick.x : simplify(c);
}

/** parse "Am7", "F#maj7", "Bbsus4", "Dadd9", "C", "Bdim" (♯/♭ or #/b) */
export function parseChord(s: string): CompChord | null {
  const m = /^\s*([A-Ga-g])([#♯b♭]?)(m(?!aj))?(maj7|m7|7|sus2|sus4|add9|dim7|dim|6)?\s*$/.exec(s);
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase() as 'C'];
  const root = (base + (m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0) + 12) % 12;
  const tail = m[4] ?? '';
  if (tail.startsWith('dim')) return { root, quality: 'dim', ext: tail === 'dim7' ? '7' : '' };
  const minor = !!m[3];
  if (tail === 'm7') return { root, quality: 'min', ext: 'm7' };
  if (minor && tail === '7') return { root, quality: 'min', ext: 'm7' };
  if (minor && tail === '6') return { root, quality: 'min', ext: 'm6' };
  return { root, quality: minor ? 'min' : 'maj', ext: (tail as Ext) || '' };
}
