/**
 * Drums for the composer (plan C6.3b) and the drum view: the General MIDI kit map (which note is
 * which drum, as e-drum kits send them), grooves for each section role with several variations,
 * fills at section ends, and an editable step grid. Patterns are text, one lane per drum:
 * 'x' accent, 'o' normal, 'g' ghost, '-' rest; one character per step.
 */

export type Lane = 'crash' | 'ride' | 'hatOpen' | 'hatClosed' | 'hatPedal' | 'snare' | 'rim' | 'tomHigh' | 'tomMid' | 'tomLow' | 'kick';
export const LANES: Lane[] = ['crash', 'ride', 'hatOpen', 'hatClosed', 'snare', 'rim', 'tomHigh', 'tomMid', 'tomLow', 'kick'];

export const LANE_NAMES: Record<Lane, string> = {
  crash: 'Crash',
  ride: 'Ride',
  hatOpen: 'Open hi-hat',
  hatClosed: 'Hi-hat',
  hatPedal: 'Hi-hat pedal',
  snare: 'Snare',
  rim: 'Rim / cross-stick',
  tomHigh: 'High tom',
  tomMid: 'Mid tom',
  tomLow: 'Floor tom',
  kick: 'Kick',
};

/** the note each lane writes */
export const LANE_NOTE: Record<Lane, number> = { crash: 49, ride: 51, hatOpen: 46, hatClosed: 42, hatPedal: 44, snare: 38, rim: 37, tomHigh: 48, tomMid: 47, tomLow: 43, kick: 36 };

/** General MIDI percussion (channel 10): every note an e-drum kit commonly sends → its drum */
export const GM_KIT: Record<number, Lane> = {
  35: 'kick', 36: 'kick',
  37: 'rim', 38: 'snare', 39: 'snare', 40: 'snare',
  41: 'tomLow', 43: 'tomLow', 45: 'tomMid', 47: 'tomMid', 48: 'tomHigh', 50: 'tomHigh',
  42: 'hatClosed', 44: 'hatPedal', 46: 'hatOpen',
  // common e-kit extras (Roland / Alesis): hi-hat edge closed and open, floor-tom rim
  22: 'hatClosed', 26: 'hatOpen', 58: 'tomLow',
  49: 'crash', 52: 'crash', 55: 'crash', 57: 'crash',
  51: 'ride', 53: 'ride', 59: 'ride',
};

export const laneOf = (note: number): Lane | null => GM_KIT[note] ?? null;

export type Role = 'intro' | 'verse' | 'pre-chorus' | 'chorus' | 'bridge' | 'instrumental' | 'outro';

export interface Groove {
  id: string;
  name: string;
  beats: number;
  /** steps per beat (4 = sixteenths, 3 = triplet eighths) */
  perBeat: number;
  lanes: Partial<Record<Lane, string>>;
  roles: Role[];
}

const G = (id: string, name: string, beats: number, perBeat: number, roles: Role[], lanes: Partial<Record<Lane, string>>): Groove => ({ id, name, beats, perBeat, roles, lanes });

export const GROOVES: Groove[] = [
  G('pulse', 'Quiet pulse', 4, 4, ['intro', 'outro'], { hatClosed: 'o---o---o---o---', kick: 'x-------x-------' }),
  G('ballad', 'Ballad (cross-stick)', 4, 4, ['intro', 'verse', 'bridge'], { hatClosed: 'g-o-g-o-g-o-g-o-', rim: '----o-------o---', kick: 'x-------x-------' }),
  G('basic', 'Basic beat', 4, 4, ['verse', 'instrumental'], { hatClosed: 'o-o-o-o-o-o-o-o-', snare: '----x-------x---', kick: 'x-------x-------' }),
  G('pop', 'Pop drive', 4, 4, ['verse', 'pre-chorus'], { hatClosed: 'o-o-o-o-o-o-o-o-', snare: '----x-------x---', kick: 'x-----x-x-------' }),
  G('build16', 'Sixteenth build', 4, 4, ['pre-chorus'], { hatClosed: 'xoooxoooxoooxooo', snare: '----x-------x---', kick: 'x-----x-x-x-----' }),
  G('chorus', 'Big chorus (ride)', 4, 4, ['chorus', 'outro'], { ride: 'x-o-x-o-x-o-x-o-', snare: '----x-------x---', kick: 'x-----x-x-----x-' }),
  G('openhat', 'Open hats', 4, 4, ['chorus', 'instrumental'], { hatClosed: 'o---o---o---o---', hatOpen: '--o---o---o---o-', snare: '----x-------x---', kick: 'x-----x-x-------' }),
  G('floor', 'Four on the floor', 4, 4, ['chorus'], { hatClosed: 'o---o---o---o---', hatOpen: '--o---o---o---o-', snare: '----x-------x---', kick: 'x---x---x---x---' }),
  G('half', 'Half-time', 4, 4, ['bridge', 'intro'], { hatClosed: 'o-o-o-o-o-o-o-o-', snare: '--------x-------', kick: 'x-----x---------' }),
  G('funk', 'Funk sixteenths', 4, 4, ['verse', 'instrumental'], { hatClosed: 'oooooooooooooooo', snare: '----x--g-g--x--g', kick: 'x--x--x---x-----' }),
  G('shuffle', 'Shuffle (triplet feel)', 4, 3, ['verse', 'chorus', 'instrumental'], { hatClosed: 'o-oo-oo-oo-o', snare: '---x-----x--', kick: 'x-----x-----' }),
  G('pulse3', 'Quiet pulse (3/4)', 3, 4, ['intro', 'outro'], { hatClosed: 'o---o---o---', kick: 'x-----------' }),
  G('waltz', 'Waltz', 3, 4, ['verse', 'bridge', 'intro'], { hatClosed: 'o---o---o---', rim: '----o---o---', kick: 'x-----------' }),
  G('rock3', '3/4 backbeat', 3, 4, ['verse', 'chorus', 'instrumental'], { hatClosed: 'o-o-o-o-o-o-', snare: '--------x---', kick: 'x---x-------' }),
  G('chorus3', 'Big chorus (3/4)', 3, 4, ['chorus', 'outro'], { ride: 'x-o-x-o-x-o-', snare: '----x---x---', kick: 'x-------x-x-' }),
];

/** a plain groove for any metre the library has no pattern for */
function genericGroove(beats: number, busy: boolean): Groove {
  const steps = beats * 4;
  const lane = (f: (i: number) => string) => Array.from({ length: steps }, (_, i) => f(i)).join('');
  const mid = Math.floor(beats / 2) * 4;
  return G(busy ? `generic${beats}b` : `generic${beats}`, busy ? `Backbeat (${beats}/4)` : `Pulse (${beats}/4)`, beats, 4, busy ? ['verse', 'chorus', 'instrumental'] : ['intro', 'outro', 'bridge'], {
    hatClosed: lane((i) => (i % (busy ? 2 : 4) === 0 ? 'o' : '-')),
    kick: lane((i) => (i === 0 ? 'x' : '-')),
    snare: busy ? lane((i) => (i === mid ? 'x' : '-')) : undefined,
  });
}

export function groovesFor(beats: number): Groove[] {
  const fit = GROOVES.filter((g) => g.beats === beats);
  return fit.length ? fit : [genericGroove(beats, false), genericGroove(beats, true)];
}

/** the grooves that suit a role, best first, then the rest */
export function groovesForRole(role: Role, beats: number): Groove[] {
  const all = groovesFor(beats);
  return [...all.filter((g) => g.roles.includes(role)), ...all.filter((g) => !g.roles.includes(role))];
}

export const grooveById = (id: string, beats: number) => groovesFor(beats).find((g) => g.id === id) ?? groovesFor(beats)[0];

export interface Fill {
  id: string;
  name: string;
  /** how many beats at the end of the bar it replaces (0 = the whole bar) */
  beats: number;
  /** sixteenth steps covering `beats` (or the whole bar when 0, written for 4 beats) */
  lanes: Partial<Record<Lane, string>>;
}

export const FILLS: Fill[] = [
  { id: 'none', name: 'No fill', beats: 0, lanes: {} },
  { id: 'pickup', name: 'Snare pickup', beats: 1, lanes: { snare: 'g-ox', kick: 'x---' } },
  { id: 'toms', name: 'Tom roll', beats: 1, lanes: { snare: 'x---', tomHigh: '-x--', tomLow: '--xx' } },
  { id: 'roll2', name: 'Two-beat roll', beats: 2, lanes: { snare: 'oooo----', tomHigh: '----oo--', tomLow: '------xx', kick: 'x---x---' } },
  { id: 'build', name: 'Snare build-up (whole bar)', beats: 0, lanes: { snare: 'o-o-o-o-oooooooo', kick: 'x---x---x---x---' } },
  { id: 'stop', name: 'Stop (hit and rest)', beats: 0, lanes: { crash: 'x---------------', kick: 'x---------------' } },
];

export const fillById = (id: string) => FILLS.find((f) => f.id === id) ?? FILLS[0];

/** the default fill at the end of a section going into `next` */
export function defaultFill(role: Role, next: Role | null): string {
  if (!next) return 'none';
  if (next === 'chorus') return role === 'pre-chorus' ? 'build' : 'roll2';
  if (role === 'intro') return 'pickup';
  if (next === 'outro') return 'stop';
  return 'toms';
}

const VEL: Record<string, number> = { x: 112, o: 86, g: 40 };

export interface DrumHit {
  tick: number;
  dur: number;
  pitch: number;
  velocity: number;
  lane: Lane;
}

/** cycle one grid cell: rest → normal → accent → ghost → rest */
export function toggleStep(g: Groove, lane: Lane, step: number): Groove {
  const steps = g.beats * g.perBeat;
  const row = (g.lanes[lane] ?? '-'.repeat(steps)).padEnd(steps, '-').split('');
  row[step] = ({ '-': 'o', o: 'x', x: 'g', g: '-' } as Record<string, string>)[row[step]] ?? '-';
  const s = row.join('');
  return { ...g, id: g.id.endsWith('*') ? g.id : `${g.id}*`, name: g.name.endsWith(' (edited)') ? g.name : `${g.name} (edited)`, lanes: { ...g.lanes, [lane]: /[^-]/.test(s) ? s : undefined } };
}

function lanesToHits(lanes: Partial<Record<Lane, string>>, startTick: number, stepT: number, energy: number, from = 0): DrumHit[] {
  const out: DrumHit[] = [];
  for (const lane of Object.keys(lanes) as Lane[]) {
    const s = lanes[lane];
    if (!s) continue;
    for (let i = from; i < s.length; i++) {
      const v = VEL[s[i]];
      if (!v) continue;
      out.push({ tick: Math.round(startTick + (i - from) * stepT), dur: Math.round(stepT), pitch: LANE_NOTE[lane], lane, velocity: Math.max(1, Math.min(127, Math.round(v * (0.82 + energy * 0.28)))) });
    }
  }
  return out;
}

/**
 * One bar of drums: the groove, with a fill replacing its last beats when given, and a crash on
 * the downbeat when the bar opens a section (unless the groove already crashes).
 */
export function drumBar(g: Groove, barTick: number, beatTicks: number, opts: { energy?: number; fill?: Fill; crash?: boolean } = {}): DrumHit[] {
  const energy = opts.energy ?? 0.6;
  const stepT = beatTicks / g.perBeat;
  const fill = opts.fill && opts.fill.id !== 'none' ? opts.fill : undefined;
  const fillBeats = fill ? (fill.beats === 0 ? g.beats : Math.min(fill.beats, g.beats)) : 0;
  const grooveEnd = (g.beats - fillBeats) * beatTicks;
  const hits = lanesToHits(g.lanes, barTick, stepT, energy).filter((h) => h.tick - barTick < grooveEnd);
  if (fill) {
    const fStep = beatTicks / 4;
    // a whole-bar fill written for 4 beats keeps its last `beats` beats in shorter bars
    const from = fill.beats === 0 ? Math.max(0, 16 - g.beats * 4) : 0;
    hits.push(...lanesToHits(fill.lanes, barTick + grooveEnd, fStep, Math.min(1, energy + 0.15), from));
  }
  if (opts.crash && !hits.some((h) => h.lane === 'crash' && h.tick === barTick)) {
    hits.push({ tick: barTick, dur: beatTicks, pitch: LANE_NOTE.crash, lane: 'crash', velocity: Math.round(96 + energy * 24) });
    // the crash replaces the hi-hat / ride on the downbeat
    return hits.filter((h) => !(h.tick === barTick && (h.lane === 'hatClosed' || h.lane === 'ride'))).sort((a, b) => a.tick - b.tick);
  }
  return hits.sort((a, b) => a.tick - b.tick);
}
