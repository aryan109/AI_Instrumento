import { describe, it, expect } from 'vitest';
import { spellPitch } from '@keysutra/music-core';
import { labelIndex } from './labels';
import { FLAT_NAMES, KEY_FIFTHS, SARGAM_NAMES, SHARP_NAMES } from './layout';

/** the text drawn in an atlas cell (mirrors makeLabelAtlas' rows) */
const ROWS = [FLAT_NAMES, SARGAM_NAMES, [...Array.from({ length: 9 }, (_, i) => `C${i}`), 'E♯'], SHARP_NAMES];
const text = (i: number) => ROWS[Math.floor(i / 12)][i % 12];
const sheet = (pitch: number, tonic: number) => {
  const [name] = spellPitch(pitch, KEY_FIFTHS[tonic]).split('/');
  return name[0].toUpperCase() + name.slice(1).replace('#', '♯').replace(/b$/, '♭');
};

describe('3D key and note labels follow the key signature (match the sheet music)', () => {
  it('D♭ major: the first note of Jan Gan Man reads D♭ on the keys and on the sheet', () => {
    expect(text(labelIndex(61, 'western', 1))).toBe('D♭');
    expect(text(labelIndex(66, 'western', 1))).toBe('G♭');
    expect(text(labelIndex(61, 'western', 0))).toBe('C♯'); // C major spells sharps, like the sheet
  });

  it('every pitch in every major key matches music-core spelling', () => {
    for (let tonic = 0; tonic < 12; tonic++)
      for (let p = 60; p < 72; p++) {
        expect(text(labelIndex(p, 'western', tonic)), `tonic ${tonic} pitch ${p}`).toBe(sheet(p, tonic));
      }
  });

  it('key labels still tag every C with its octave; sargam is unchanged', () => {
    expect(text(labelIndex(60, 'western', 1, true))).toBe('C4');
    expect(text(labelIndex(61, 'sargam', 1))).toBe('Sa');
    expect(labelIndex(61, 'none', 1)).toBe(-1);
  });
});
