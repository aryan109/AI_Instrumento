/**
 * The composer (plan C6.3b): from a song's analysis — its bars (found from the playing when the
 * file's grid says nothing), key, chords per bar and repeated sections — name the sections
 * (intro, verse, chorus …), choose chords per section (as played, simple, colour, re-harmonised),
 * and write rhythm guitar (shapes + strum / picking), a lead guitar line from the melody, bass and
 * drums (grooves per section, fills at the ends). Everything is ticks on the song's own bar grid
 * (bar 1 at tick 0, ARRANGE_PPQ per beat); `barClock` maps that grid to song seconds.
 * Deterministic; every part is a suggestion the learner changes.
 */
import type { ChordValue, SectionValue } from './analysis-review';
import { ARRANGE_PPQ, type ArrNote } from './arrange';
import { writeMultiTrackSmf, type TickTrack } from './smf-writer';
import { chordLabel, colour, reharm, romanOf, simplify, type ChordMode, type CompChord, type KeyInfo } from './theory';
import { asciiTab, bestShape, chordShapes, leadTab, patternById, patternsFor, shapeText, strumBar, type ChordShape, type StrumStep, type TabBar, type TabNote } from './guitar';
import { defaultFill, drumBar, fillById, grooveById, groovesForRole, LANE_NAMES, type DrumHit, type Groove, type Role } from './drums';

export type { Role } from './drums';

// ------------------------------------------------------------------ the bar grid

export interface GridBar {
  bar: number;
  start: number;
  end: number;
}

/** song seconds ↔ ticks on the analysis' bars (piecewise linear: a tempo per bar) */
export function barClock(bars: GridBar[], beatsPerBar: number) {
  const sorted = [...bars].sort((a, b) => a.bar - b.bar);
  const barT = beatsPerBar * ARRANGE_PPQ;
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const len = (b: GridBar) => Math.max(1e-3, b.end - b.start);
  const toTick = (sec: number): number => {
    if (!first) return 0;
    if (sec < first.start) return (first.bar - 1) * barT + ((sec - first.start) / len(first)) * barT;
    let lo = 0;
    let hi = sorted.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (sorted[mid].start <= sec) lo = mid;
      else hi = mid - 1;
    }
    const b = sorted[lo];
    return (b.bar - 1) * barT + ((sec - b.start) / len(b)) * barT;
  };
  const toSec = (tick: number): number => {
    if (!first) return 0;
    const i = Math.floor(tick / barT) + 1;
    const b = sorted.find((x) => x.bar === i) ?? (i < first.bar ? first : last);
    const frac = (tick - (b.bar - 1) * barT) / barT;
    return b.start + frac * len(b);
  };
  /** tempo changes for a MIDI file: one per bar where the tempo really moves */
  const tempos = (): { tick: number; usPerBeat: number }[] => {
    const out: { tick: number; usPerBeat: number }[] = [];
    for (const b of sorted) {
      const us = (len(b) / beatsPerBar) * 1e6;
      if (!out.length || Math.abs(us - out[out.length - 1].usPerBeat) / us > 0.005) out.push({ tick: out.length ? (b.bar - 1) * barT : 0, usPerBeat: us });
    }
    return out.length ? out : [{ tick: 0, usPerBeat: 500000 }];
  };
  return { toTick, toSec, tempos, barTicks: barT };
}

/** 0–1 per bar: how much is played (notes × velocity), smoothed against the song's busiest bar */
export function barEnergy(notes: { start: number; end: number; velocity: number }[], bars: GridBar[]): Map<number, number> {
  const raw = bars.map((b) => notes.filter((n) => n.start >= b.start && n.start < b.end).reduce((a, n) => a + 0.4 + n.velocity / 127, 0));
  const max = Math.max(1e-6, ...raw);
  return new Map(bars.map((b, i) => [b.bar, raw[i] / max]));
}

// ------------------------------------------------------------------ naming sections

export const ROLE_NAMES: Record<Role, string> = { intro: 'Intro', verse: 'Verse', 'pre-chorus': 'Pre-chorus', chorus: 'Chorus', bridge: 'Bridge', instrumental: 'Instrumental', outro: 'Outro' };
export const ROLES = Object.keys(ROLE_NAMES) as Role[];

export interface NamedSection extends SectionValue {
  role: Role;
  /** "Verse 2", "Chorus", "Intro" */
  name: string;
  confidence: number;
  /** why the role was chosen, in words */
  why: string;
}

/**
 * Roles from the repeat letters (A, B …), where a section sits, and how much is played in it:
 *   - the earliest repeated letter is the verse; another repeated letter, the louder one, the chorus
 *   - a repeated letter always right before the chorus is the pre-chorus
 *   - a one-off first section is the intro, a one-off last section the outro, a one-off in the
 *     middle the bridge; a short letter only at the very start and end is intro and outro
 */
export function nameSections(sections: SectionValue[], energy?: Map<number, number>, roles?: (Role | undefined)[]): NamedSection[] {
  if (!sections.length) return [];
  const n = sections.length;
  const e = (s: SectionValue) => {
    if (!energy) return 0.5;
    let sum = 0;
    let k = 0;
    for (let b = s.startBar; b <= s.endBar; b++) {
      sum += energy.get(b) ?? 0;
      k++;
    }
    return k ? sum / k : 0;
  };
  const byLabel = new Map<string, number[]>();
  sections.forEach((s, i) => byLabel.set(s.label, [...(byLabel.get(s.label) ?? []), i]));
  const lens = sections.map((s) => s.endBar - s.startBar + 1);
  const median = [...lens].sort((a, b) => a - b)[Math.floor(n / 2)];
  const avgE = (label: string) => byLabel.get(label)!.reduce((a, i) => a + e(sections[i]), 0) / byLabel.get(label)!.length;

  const role: (Role | null)[] = new Array(n).fill(null);
  const why: string[] = new Array(n).fill('');
  const conf: number[] = new Array(n).fill(0.5);

  // intro / outro pair: a short letter found only first and last
  for (const [label, idx] of byLabel) {
    if (n >= 3 && idx.length === 2 && idx[0] === 0 && idx[1] === n - 1 && lens[0] <= Math.max(4, median / 2)) {
      role[0] = 'intro';
      role[n - 1] = 'outro';
      why[0] = why[n - 1] = `${label} is short and only opens and closes the song`;
      conf[0] = conf[n - 1] = 0.6;
    }
  }
  const repeated = [...byLabel.entries()].filter(([, idx]) => idx.filter((i) => role[i] === null).length >= 2).map(([l]) => l);
  const firstAt = (l: string) => byLabel.get(l)!.find((i) => role[i] === null) ?? n;
  repeated.sort((a, b) => firstAt(a) - firstAt(b));
  let verse: string | undefined;
  let chorus: string | undefined;
  if (repeated.length === 1) verse = repeated[0];
  else if (repeated.length >= 2) {
    // the chorus: the loudest repeated letter; the verse: the earliest of the others
    const loud = [...repeated].sort((a, b) => avgE(b) - avgE(a) || byLabel.get(b)!.length - byLabel.get(a)!.length || firstAt(b) - firstAt(a))[0];
    chorus = loud;
    verse = repeated.find((l) => l !== loud);
  }
  for (const l of repeated) {
    const idx = byLabel.get(l)!.filter((i) => role[i] === null);
    let r: Role;
    let w: string;
    let c: number;
    if (l === chorus) {
      r = 'chorus';
      w = `${l} repeats ${idx.length}× and is the fullest part`;
      c = verse && avgE(l) - avgE(verse) > 0.08 ? 0.75 : 0.55;
    } else if (l === verse) {
      r = 'verse';
      w = `${l} repeats ${idx.length}× and comes first`;
      c = chorus ? 0.65 : 0.5;
    } else if (chorus && idx.every((i) => sections[i + 1]?.label === chorus)) {
      r = 'pre-chorus';
      w = `${l} always leads into the chorus`;
      c = 0.6;
    } else {
      r = 'instrumental';
      w = `${l} repeats ${idx.length}×`;
      c = 0.35;
    }
    for (const i of idx) {
      role[i] = r;
      why[i] = w;
      conf[i] = c;
    }
  }
  // one-off sections
  const seenChorusBefore = (i: number) => role.slice(0, i).some((r) => r === 'chorus' || r === 'verse');
  for (let i = 0; i < n; i++) {
    if (role[i] !== null) continue;
    if (n === 1) [role[i], why[i], conf[i]] = ['verse', 'the only section found', 0.3];
    else if (i === 0) [role[i], why[i], conf[i]] = ['intro', 'a one-off section at the start', 0.6];
    else if (i === n - 1) [role[i], why[i], conf[i]] = ['outro', 'a one-off section at the end', 0.55];
    else if (seenChorusBefore(i)) [role[i], why[i], conf[i]] = ['bridge', 'a one-off section after the main parts', 0.5];
    else [role[i], why[i], conf[i]] = ['instrumental', 'a one-off section', 0.35];
  }
  // the learner's choices win
  roles?.forEach((r, i) => {
    if (r && i < n) [role[i], why[i], conf[i]] = [r, 'set by you', 1];
  });
  // numbering: roles that occur more than once get "1, 2 …"
  const total = new Map<Role, number>();
  role.forEach((r) => total.set(r!, (total.get(r!) ?? 0) + 1));
  const count = new Map<Role, number>();
  return sections.map((s, i) => {
    const r = role[i]!;
    const k = (count.get(r) ?? 0) + 1;
    count.set(r, k);
    return { ...s, role: r, name: (total.get(r) ?? 0) > 1 ? `${ROLE_NAMES[r]} ${k}` : ROLE_NAMES[r], confidence: conf[i], why: why[i] };
  });
}

// ------------------------------------------------------------------ the plan per section

export type GuitarPart = 'strum' | 'lead' | 'both' | 'off';

export interface SectionPlan {
  chordMode: ChordMode;
  /** a strum pattern id (guitar.ts) */
  strum: string;
  guitar: GuitarPart;
  /** a groove id (drums.ts) or 'off' */
  groove: string;
  /** an edited copy of the groove, when the learner changed the grid */
  grooveEdit?: Groove;
  fill: string;
  bass: 'off' | 'roots' | 'root-fifth' | 'eighths';
  /** re-harmonise variant (cycle through substitutes) */
  variant?: number;
}

const ROLE_DEFAULTS: Record<Role, { strum: string[]; guitar: GuitarPart; bass: SectionPlan['bass']; chordMode: ChordMode }> = {
  intro: { strum: ['travis', 'travis3'], guitar: 'strum', bass: 'roots', chordMode: 'played' },
  verse: { strum: ['pop', 'waltz'], guitar: 'strum', bass: 'root-fifth', chordMode: 'played' },
  'pre-chorus': { strum: ['folk', 'waltz'], guitar: 'strum', bass: 'root-fifth', chordMode: 'colour' },
  chorus: { strum: ['folk', 'waltz'], guitar: 'both', bass: 'eighths', chordMode: 'played' },
  bridge: { strum: ['ballad', 'downs3'], guitar: 'strum', bass: 'roots', chordMode: 'colour' },
  instrumental: { strum: ['pop', 'waltz'], guitar: 'lead', bass: 'root-fifth', chordMode: 'played' },
  outro: { strum: ['downs', 'downs3'], guitar: 'strum', bass: 'roots', chordMode: 'played' },
};

/** a sensible starting plan for each section, from its role and what follows */
export function defaultPlans(sections: NamedSection[], beats: number): SectionPlan[] {
  const strumIds = patternsFor(beats).map((x) => x.id);
  return sections.map((s, i) => {
    const d = ROLE_DEFAULTS[s.role];
    return {
      chordMode: d.chordMode,
      strum: d.strum.find((id) => strumIds.includes(id)) ?? strumIds[0],
      guitar: d.guitar,
      groove: groovesForRole(s.role, beats)[0].id,
      fill: defaultFill(s.role, sections[i + 1]?.role ?? null),
      bass: d.bass,
    };
  });
}

// ------------------------------------------------------------------ composing

export interface ComposeInput {
  bars: GridBar[];
  /** chord per bar (the reviewed analysis) */
  chords: { bar: number; chord: ChordValue | null }[];
  key: KeyInfo;
  meter: [number, number];
  sections: NamedSection[];
  plans: SectionPlan[];
  /** the song's melody in seconds */
  melody: { pitch: number; start: number; end: number; velocity: number }[];
  /** chosen shape per chord label (index into chordShapes), when the learner picked another */
  shapeChoice?: Record<string, number>;
}

export interface ComposedBar {
  bar: number;
  tick: number;
  section: number;
  chord: CompChord | null;
  label: string;
  roman: string;
  strum?: StrumStep[];
}

export interface Composition {
  beats: number;
  beatTicks: number;
  bars: ComposedBar[];
  /** chord label → the shape used */
  shapes: Record<string, ChordShape>;
  parts: { rhythm: TabNote[]; lead: TabNote[]; bass: ArrNote[]; drums: DrumHit[] };
  melody: ArrNote[];
}

/** the chord of each bar of a section under a chord mode */
export function sectionChords(bars: { bar: number; chord: ChordValue | null }[], key: KeyInfo, mode: ChordMode, melodyPcsByBar: Map<number, number[]>, variant = 0): (CompChord | null)[] {
  return bars.map((b, i) => {
    if (!b.chord) return null;
    const c: CompChord = { root: b.chord.root, quality: b.chord.quality };
    if (mode === 'played') return c;
    if (mode === 'simple') return simplify(c);
    if (mode === 'colour') return colour(c, key, i === bars.length - 1);
    return reharm(c, key, melodyPcsByBar.get(b.bar) ?? [], variant + i);
  });
}

function bassBar(chord: CompChord, next: CompChord | null, kind: SectionPlan['bass'], tick: number, beats: number, beatT: number, energy: number): ArrNote[] {
  if (kind === 'off') return [];
  const root = 28 + ((chord.root - 28 + 120) % 12); // E1 … D♯2
  const fifth = root + 7 <= 55 ? root + 7 : root - 5;
  const v = (b: number) => Math.round(Math.min(127, b + energy * 22));
  if (kind === 'roots') return [{ tick, dur: beats * beatT - 30, pitch: root, velocity: v(70) }];
  if (kind === 'root-fifth') {
    const half = Math.ceil(beats / 2);
    return [
      { tick, dur: half * beatT - 30, pitch: root, velocity: v(74) },
      { tick: tick + half * beatT, dur: (beats - half) * beatT - 30, pitch: fifth, velocity: v(66) },
    ];
  }
  const out: ArrNote[] = [];
  for (let i = 0; i < beats * 2; i++) {
    // the last eighth walks to a semitone below the next root
    const p = i === beats * 2 - 1 && next ? 28 + ((next.root - 28 + 120) % 12) - 1 : i === beats ? fifth : root;
    out.push({ tick: tick + (i * beatT) / 2, dur: beatT / 2 - 30, pitch: p, velocity: v(i % 2 ? 64 : 76) });
  }
  return out;
}

export function compose(input: ComposeInput): Composition {
  const [beats, den] = input.meter;
  const beatT = (ARRANGE_PPQ * 4) / den;
  const clock = barClock(input.bars, beats);
  const barT = beats * beatT;
  const chordOf = new Map(input.chords.map((c) => [c.bar, c.chord]));
  const energy = barEnergy(input.melody, input.bars);
  // melody notes as ticks, and which pitch classes sound in each bar (for re-harmonising)
  const melody: ArrNote[] = input.melody.map((n) => {
    const t = Math.round(clock.toTick(n.start));
    return { tick: t, dur: Math.max(30, Math.round(clock.toTick(n.end)) - t), pitch: n.pitch, velocity: n.velocity };
  });
  const pcsByBar = new Map<number, number[]>();
  for (const n of melody) {
    const b = Math.floor(n.tick / barT) + 1;
    pcsByBar.set(b, [...(pcsByBar.get(b) ?? []), n.pitch % 12]);
  }
  const sections = input.sections.length ? input.sections : [{ label: 'A', startBar: input.bars[0]?.bar ?? 1, endBar: input.bars[input.bars.length - 1]?.bar ?? 1, role: 'verse' as Role, name: 'Verse', confidence: 0.3, why: '' }];
  const plans = input.plans.length === sections.length ? input.plans : defaultPlans(sections as NamedSection[], beats);

  const bars: ComposedBar[] = [];
  const rhythm: TabNote[] = [];
  const bass: ArrNote[] = [];
  const drums: DrumHit[] = [];
  const shapes: Record<string, ChordShape> = {};
  const shapeFor = (c: CompChord) => {
    const label = chordLabel(c, input.key);
    if (!shapes[label]) {
      const all = chordShapes(c);
      shapes[label] = all[input.shapeChoice?.[label] ?? 0] ?? all[0] ?? bestShape({ root: c.root, quality: c.quality === 'dim' ? 'min' : c.quality });
    }
    return shapes[label];
  };
  const leadBars = new Set<number>();

  sections.forEach((s, si) => {
    const plan = plans[si];
    const secBars = [];
    for (let b = s.startBar; b <= s.endBar; b++) secBars.push({ bar: b, chord: chordOf.get(b) ?? null });
    const chords = sectionChords(secBars, input.key, plan.chordMode, pcsByBar, plan.variant ?? 0);
    const pattern = patternById(plan.strum, beats);
    const groove = plan.grooveEdit ?? (plan.groove === 'off' ? null : grooveById(plan.groove, beats));
    secBars.forEach((b, k) => {
      const tick = (b.bar - 1) * barT;
      const c = chords[k];
      const e = energy.get(b.bar) ?? 0.5;
      const sectionEnergy = Math.min(1, 0.3 + e * 0.5 + (s.role === 'chorus' ? 0.2 : s.role === 'intro' || s.role === 'outro' ? -0.1 : 0));
      const strums = plan.guitar === 'strum' || plan.guitar === 'both';
      bars.push({ bar: b.bar, tick, section: si, chord: c, label: c ? chordLabel(c, input.key) : '—', roman: c ? romanOf(c, input.key) : '', strum: c && strums && !pattern.fingers ? pattern.steps : undefined });
      if (c && strums) rhythm.push(...strumBar(shapeFor(c), pattern, tick, beatT, sectionEnergy, b.bar));
      else if (c) shapeFor(c);
      if (plan.guitar === 'lead' || plan.guitar === 'both') leadBars.add(b.bar);
      if (c) bass.push(...bassBar(c, chords[k + 1] ?? chordOf.get(b.bar + 1) ?? null, plan.bass, tick, beats, beatT, sectionEnergy));
      if (groove) {
        const last = k === secBars.length - 1;
        drums.push(...drumBar(groove, tick, beatT, { energy: sectionEnergy, fill: last ? fillById(plan.fill) : undefined, crash: k === 0 && si > 0 && s.role !== 'bridge' }));
      }
    });
  });

  const lead = leadTab(melody.filter((n) => leadBars.has(Math.floor(n.tick / barT) + 1)));
  return { beats, beatTicks: beatT, bars, shapes, parts: { rhythm, lead, bass, drums }, melody };
}

// ------------------------------------------------------------------ outputs

export interface SongFacts {
  title: string;
  bpm: number;
  key: string;
  meter: [number, number];
  grid: 'file' | 'estimate';
}

/** the whole song as text: facts, chord chart per section, chord shapes, and tabs */
export function compositionText(facts: SongFacts, comp: Composition, sections: NamedSection[], key: KeyInfo, opts: { lead?: boolean } = {}): string {
  const out: string[] = [];
  out.push(facts.title, `${Math.round(facts.bpm)} BPM · ${facts.key} · ${facts.meter[0]}/${facts.meter[1]}${facts.grid === 'estimate' ? ' · tempo and bars found from the playing' : ''}`, '', 'Generated by KeySutra as a suggestion: change it to taste.', '');
  out.push('CHORD SHAPES (low E → high e, x = not played)');
  for (const [label, s] of Object.entries(comp.shapes)) out.push(`  ${label.padEnd(8)} ${shapeText(s)}${s.barre ? `  (barre at fret ${s.barre.fret})` : ''}`);
  out.push('');
  sections.forEach((s, si) => {
    const bars = comp.bars.filter((b) => b.section === si);
    out.push(`[${s.name}]  bars ${s.startBar}–${s.endBar}`);
    out.push('  ' + bars.map((b) => `| ${b.label} `).join('') + '|');
    out.push('  ' + bars.map((b) => `| ${b.roman || ' '} `).join('') + '|');
    const tabBars: TabBar[] = bars.map((b) => ({ bar: b.bar, tick: b.tick, beats: comp.beats, chord: b.label, strum: b.strum }));
    const start = bars[0]?.tick ?? 0;
    const end = (bars[bars.length - 1]?.tick ?? 0) + comp.beats * comp.beatTicks;
    const inSec = (n: { tick: number }) => n.tick >= start && n.tick < end;
    const rhythm = comp.parts.rhythm.filter(inSec);
    if (rhythm.length) out.push('', '  Rhythm guitar', asciiTab(rhythm, tabBars, comp.beatTicks).replace(/^/gm, '  '));
    const lead = comp.parts.lead.filter(inSec);
    if (opts.lead !== false && lead.length) out.push('  Lead guitar', asciiTab(lead, tabBars.map((b) => ({ ...b, strum: undefined })), comp.beatTicks).replace(/^/gm, '  '));
    out.push('');
  });
  void key;
  return out.join('\n');
}

/** a drum pattern as text, one lane per row */
export function grooveText(g: Groove): string {
  return Object.entries(g.lanes)
    .filter(([, s]) => s)
    .map(([lane, s]) => `${LANE_NAMES[lane as keyof typeof LANE_NAMES].padEnd(18)}|${s}|`)
    .join('\n');
}

export interface ExportParts {
  melody?: boolean;
  rhythm?: boolean;
  lead?: boolean;
  bass?: boolean;
  drums?: boolean;
}

/** a multi-track MIDI file of the composition on the song's own (possibly found) tempo grid */
export function exportComposition(comp: Composition, bars: GridBar[], title: string, meter: [number, number], which: ExportParts = {}): Uint8Array {
  const clock = barClock(bars, meter[0]);
  const tracks: TickTrack[] = [];
  const on = (k: keyof ExportParts) => which[k] !== false;
  if (on('melody')) tracks.push({ name: 'Melody', channel: 0, program: 0, notes: comp.melody });
  if (on('rhythm') && comp.parts.rhythm.length) tracks.push({ name: 'Rhythm guitar (generated)', channel: 2, program: 25, notes: comp.parts.rhythm });
  if (on('lead') && comp.parts.lead.length) tracks.push({ name: 'Lead guitar (generated)', channel: 3, program: 27, notes: comp.parts.lead });
  if (on('bass') && comp.parts.bass.length) tracks.push({ name: 'Bass (generated)', channel: 4, program: 33, notes: comp.parts.bass });
  if (on('drums') && comp.parts.drums.length) tracks.push({ name: 'Drums (generated)', channel: 9, program: null, notes: comp.parts.drums });
  return writeMultiTrackSmf({ ppq: ARRANGE_PPQ, tempos: clock.tempos(), timeSig: meter, title, tracks });
}


