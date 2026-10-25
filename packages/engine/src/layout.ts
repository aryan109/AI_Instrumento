/**
 * Keyboard geometry in world units: one white key = 1 unit wide, A0 (MIDI 21) starts at x = 0.
 * The note highway is the XY plane (y up, horizon at y = 0); keys extend toward the camera (+z).
 */
export const PITCH_MIN = 21;
export const PITCH_MAX = 108;
export const WHITE_COUNT = 52;

export const WHITE_KEY = { width: 0.94, height: 0.7, length: 4.4 };
export const BLACK_KEY = { width: 0.56, height: 0.55, length: 2.85, rise: 0.36 };

/** world units per second the notes travel */
export const NOTE_SPEED = 3.4;

const BLACK_PCS = new Set([1, 3, 6, 8, 10]);
// small offsets that make black keys sit like a real piano (C# leans left, A# right…)
const BLACK_OFFSET: Record<number, number> = { 1: -0.08, 3: 0.08, 6: -0.1, 8: 0, 10: 0.1 };

export const isBlack = (pitch: number) => BLACK_PCS.has(((pitch % 12) + 12) % 12);

const whiteIndexOf = new Map<number, number>();
{
  let w = 0;
  for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
    if (!isBlack(p)) whiteIndexOf.set(p, w++);
  }
}

/** centre x of a key */
export function keyX(pitch: number): number {
  if (!isBlack(pitch)) return whiteIndexOf.get(pitch)! + 0.5;
  // black keys sit on the boundary after the white key below them
  return whiteIndexOf.get(pitch - 1)! + 1 + BLACK_OFFSET[pitch % 12];
}

/** continuous pitch -> x (for camera framing) */
export function pitchToX(pitch: number): number {
  const p = Math.min(PITCH_MAX, Math.max(PITCH_MIN, pitch));
  const lo = Math.floor(p);
  const hi = Math.min(PITCH_MAX, lo + 1);
  return keyX(lo) + (keyX(hi) - keyX(lo)) * (p - lo);
}

export function noteWidth(pitch: number): number {
  return isBlack(pitch) ? 0.5 : 0.82;
}

/** pitch-class names in flat keys and in sharp keys (C major counts as sharp, like the sheet music) */
export const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** circle-of-fifths position of the major key on each tonic (same choice as music-core's notation) */
export const KEY_FIFTHS = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
// Hindustani sargam relative to the tonic (komal = flat, tivra = sharp Ma)
export const SARGAM_NAMES = ['Sa', 're', 'Re', 'ga', 'Ga', 'ma', 'Ma′', 'Pa', 'dha', 'Dha', 'ni', 'Ni'];
