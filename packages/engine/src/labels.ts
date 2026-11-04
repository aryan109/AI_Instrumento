import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';
import { FLAT_NAMES, KEY_FIFTHS, SARGAM_NAMES, SHARP_NAMES } from './layout';

/** what the falling notes / keys show; 'finger' = the finger that plays the note (notes only) */
export type LabelMode = 'none' | 'western' | 'sargam' | 'finger';

/**
 * Glyph atlas shared by note and key labels, 12 columns x ATLAS_ROWS rows, white ink on black:
 *   row 0: pitch classes spelled with flats, row 1: sargam syllables,
 *   row 2: octave-tagged C0..C8 then E♯, row 3: pitch classes spelled with sharps,
 *   row 4: finger numbers 1..5.
 * Western names follow the song's key signature, so the 3D keys and notes match the sheet music
 * (a D♭-major song says D♭, never C♯).
 */
export const ATLAS_ROWS = 5;
const FINGER_ROW = 4 * 12;

/** atlas cell for finger 1–5, or -1 */
export const fingerLabel = (finger: number | undefined) => (finger && finger >= 1 && finger <= 5 ? FINGER_ROW + finger - 1 : -1);
const E_SHARP = 24 + 9;
const CELL = 128;

/** atlas cell for a pitch, or -1 for no label. `octaveOnC` tags every C with its octave (C4 = middle C). */
export function labelIndex(pitch: number, mode: LabelMode, tonicPc: number, octaveOnC = false): number {
  // fingers belong to notes, not pitches: see fingerLabel
  if (mode === 'none' || mode === 'finger') return -1;
  const pc = ((pitch % 12) + 12) % 12;
  if (mode === 'sargam') return 12 + ((pc - tonicPc + 12) % 12);
  if (octaveOnC && pc === 0) return 24 + Math.min(8, Math.max(0, Math.floor(pitch / 12) - 1));
  const fifths = KEY_FIFTHS[((tonicPc % 12) + 12) % 12];
  if (fifths >= 6 && pc === 5) return E_SHARP; // F♯ major spells F as E♯
  return fifths < 0 ? pc : 36 + pc;
}

export function makeLabelAtlas(): Texture {
  const width = CELL * 12;
  const height = CELL * ATLAS_ROWS;
  const canvas: HTMLCanvasElement | OffscreenCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(width, height);
  canvas.width = width;
  canvas.height = height;
  // CPU-backed canvas: Chrome rasterises GPU canvases' text non-bit-stably, which broke export
  // determinism for frames with key labels / the title card (KI-001)
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const rows = [FLAT_NAMES, SARGAM_NAMES, [...Array.from({ length: 9 }, (_, i) => `C${i}`), 'E♯'], SHARP_NAMES, ['1', '2', '3', '4', '5']];
  rows.forEach((names, row) => {
    names.forEach((name, i) => {
      ctx.font = `700 ${name.length > 2 ? 54 : 68}px Outfit, "Segoe UI", sans-serif`;
      ctx.fillText(name, i * CELL + CELL / 2, row * CELL + CELL / 2 + 4);
    });
  });
  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearMipmapLinearFilter; // key labels are seen at a grazing angle
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  return tex;
}

/** GLSL: sample label `index` at cell-local uv (0..1, y up). */
export const GLSL_ATLAS = /* glsl */ `
float atlasInk(sampler2D atlas, float index, vec2 lp) {
  float col = mod(index, 12.0);
  float row = floor(index / 12.0);
  vec2 uv = vec2((col + lp.x) / 12.0, 1.0 - (row + 1.0 - lp.y) / ${ATLAS_ROWS.toFixed(1)});
  return texture2D(atlas, uv).r;
}
`;
