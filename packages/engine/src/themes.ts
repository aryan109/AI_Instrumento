import { Color } from 'three';

export interface Theme {
  id: ThemeId;
  label: string;
  /** wall gradient bottom -> top */
  bgBottom: string;
  bgTop: string;
  /** two nebula tints */
  nebulaA: string;
  nebulaB: string;
  nebulaStrength: number;
  /** horizon line */
  horizon: string;
  /** note colours, sampled low -> high pitch across the song's range */
  stops: string[];
  /** optional separate palette for the accompaniment (left) hand */
  leftStops?: string[];
  /** how much sparks are whitened (0 = note colour, 1 = white-hot) */
  sparkHeat: number;
  dust: string;
  keyWhite: string;
  keyBlack: string;
  bloom: number;
  grain: number;
}

export type ThemeId = 'aurora' | 'royal-gold' | 'tiranga' | 'synthwave' | 'mono' | 'monsoon' | 'festival';

export const THEMES: Record<ThemeId, Theme> = {
  aurora: {
    id: 'aurora',
    label: 'Aurora',
    bgBottom: '#070a1c',
    bgTop: '#010208',
    nebulaA: '#1c4fd8',
    nebulaB: '#7a2ee0',
    nebulaStrength: 0.55,
    horizon: '#a8f0ff',
    stops: ['#00f0ff', '#2f8bff', '#8a5cff', '#ff4fd8'],
    leftStops: ['#3cffb4', '#00c2ff'],
    sparkHeat: 0.55,
    dust: '#8fb8ff',
    keyWhite: '#ece7dc',
    keyBlack: '#0b0b10',
    bloom: 0.95,
    grain: 0.035,
  },
  'royal-gold': {
    id: 'royal-gold',
    label: 'Royal Gold',
    bgBottom: '#140904',
    bgTop: '#030101',
    nebulaA: '#7a3a08',
    nebulaB: '#4a0f1e',
    nebulaStrength: 0.5,
    horizon: '#ffe3a1',
    stops: ['#ff9a1f', '#ffc94d', '#ffe9a3'],
    leftStops: ['#d9772b', '#b54a1f'],
    sparkHeat: 0.7,
    dust: '#ffcf86',
    keyWhite: '#f1e8d6',
    keyBlack: '#0e0a07',
    bloom: 0.9,
    grain: 0.04,
  },
  tiranga: {
    id: 'tiranga',
    label: 'Tiranga',
    bgBottom: '#06081f',
    bgTop: '#010109',
    nebulaA: '#1a237e',
    nebulaB: '#0d3b2a',
    nebulaStrength: 0.5,
    horizon: '#dfe6ff',
    stops: ['#ff8a1c', '#ffb057', '#fff7ee', '#5fd65a', '#139a22'],
    leftStops: ['#3d5cff', '#6c86ff'],
    sparkHeat: 0.6,
    dust: '#b9c6ff',
    keyWhite: '#efe9de',
    keyBlack: '#0b0b12',
    bloom: 0.9,
    grain: 0.035,
  },
  synthwave: {
    id: 'synthwave',
    label: 'Neon Synthwave',
    bgBottom: '#160421',
    bgTop: '#030008',
    nebulaA: '#ff2bd6',
    nebulaB: '#2540ff',
    nebulaStrength: 0.6,
    horizon: '#ff9cf2',
    stops: ['#00f6ff', '#ff2bd6', '#ff7a00'],
    leftStops: ['#7d5bff', '#2540ff'],
    sparkHeat: 0.45,
    dust: '#ff9cf2',
    keyWhite: '#e9e3f2',
    keyBlack: '#0c0712',
    bloom: 1.05,
    grain: 0.045,
  },
  mono: {
    id: 'mono',
    label: 'Minimal Mono',
    bgBottom: '#0b0c0e',
    bgTop: '#030304',
    nebulaA: '#2a2f38',
    nebulaB: '#1b1e24',
    nebulaStrength: 0.25,
    horizon: '#ffffff',
    stops: ['#cfe6ff', '#ffffff'],
    leftStops: ['#7cc4ff', '#9fd4ff'],
    sparkHeat: 0.85,
    dust: '#c8d2e0',
    keyWhite: '#f2f2f0',
    keyBlack: '#0a0a0a',
    bloom: 0.7,
    grain: 0.03,
  },
  // P4.6 packs: cool rain-light and a celebratory marigold / diya palette
  monsoon: {
    id: 'monsoon',
    label: 'Monsoon',
    bgBottom: '#06121a',
    bgTop: '#010407',
    nebulaA: '#0f4c5c',
    nebulaB: '#24345f',
    nebulaStrength: 0.45,
    horizon: '#bfeaff',
    stops: ['#5fe3d0', '#3fb6e6', '#7c9cff'],
    leftStops: ['#3c8fa8', '#5f7fbf'],
    sparkHeat: 0.5,
    dust: '#9fd0e0',
    keyWhite: '#e6ece9',
    keyBlack: '#0a0d10',
    bloom: 0.85,
    grain: 0.04,
  },
  festival: {
    id: 'festival',
    label: 'Festival',
    bgBottom: '#170708',
    bgTop: '#040102',
    nebulaA: '#8a2a0a',
    nebulaB: '#6b0f45',
    nebulaStrength: 0.55,
    horizon: '#ffe0a0',
    stops: ['#ff7a00', '#ffb81c', '#ff4f8b', '#ffd86b'],
    leftStops: ['#e0561d', '#c2185b'],
    sparkHeat: 0.75,
    dust: '#ffc978',
    keyWhite: '#f1e9da',
    keyBlack: '#100808',
    bloom: 1.0,
    grain: 0.035,
  },
};

/** sample a multi-stop gradient in linear colour space */
export function samplePalette(stops: string[], t: number, target = new Color()): Color {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  if (stops.length === 1) return target.set(stops[0]);
  const a = new Color(stops[i]);
  const b = new Color(stops[i + 1]);
  return target.copy(a).lerp(b, x - i);
}
