/**
 * On-device Performance Timeline builder (plan L1.4): the same lead-part scoring, phrases,
 * dynamics, beat grid, camera path and cues as the Python analyzer
 * (services/analyzer/src/analyzer/lead.py + timeline.py), so a MIDI file can become a lesson in the
 * browser with no service running. Kept deliberately line-for-line close to the Python reference;
 * `parity.test.ts` checks both agree on every fixture.
 */
import { TIMELINE_VERSION, type Timeline, type TimelineCue, type TimelinePart } from '@keysutra/timeline-schema';
import { parseSmf, smfToSeconds, type ParsedSmf, type TimedNote, type TimedSmf } from './smf-parser';

export type Selection = 'lead' | 'all';

const LEAD_IN = 3.5;
const TAIL = 3.0;
const CAMERA_STEP = 0.25;
const CAMERA_LOOKAHEAD = 2.6;
const CAMERA_PAD = 2;
const CAMERA_MIN_SPAN = 20;
const DYN_STEP = 0.1;
const DEFAULT_US = 500_000;

const PIANO_KEYWORDS = ['piano', 'grand', 'keys', 'keyboard', 'steinway', 'yamaha', 'upright', 'ivory', 'rhodes'];
const LEAD_KEYWORDS = ['lead', 'melody', 'vocal', 'voice', 'solo', 'theme', 'right hand', 'rh'];
const GUITAR_KEYWORDS = ['guitar', 'strum', 'nylon'];
const BASS_KEYWORDS = ['bass', 'fretless'];
const DRUM_KEYWORDS = ['drum', 'socal', 'percussion', 'kit', 'hihat', 'cymbal', 'snare', 'kick', 'tom'];

const TONIC_PC: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};

/**
 * Python's round(x, n): nearest, exact ties to even. Ties are real here (a mean of 8 integer
 * pitches is a multiple of 1/8, e.g. 66.25), where toFixed alone would round up.
 */
function pyRound(x: number, n: number): number {
  const p = 10 ** n;
  const s = x * p;
  if (Number.isInteger(s * 2) && !Number.isInteger(s)) return roundHalfEven(s) / p;
  return Number(x.toFixed(n));
}
const r4 = (x: number) => pyRound(x, 4);
/** Python round(x) to an integer: ties to even */
function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (name: string, words: string[]) => words.some((w) => new RegExp(`(^|[^a-z])${escapeRe(w)}`).test(name));

// ------------------------------------------------------------------------------------ tempo map

class TempoLookup {
  readonly ticks: number[];
  readonly tempos: number[];
  readonly secs: number[];
  constructor(readonly tpb: number, events: Map<number, number>) {
    const e = new Map(events);
    if (!e.has(0)) e.set(0, DEFAULT_US);
    this.ticks = [...e.keys()].sort((a, b) => a - b);
    this.tempos = this.ticks.map((t) => e.get(t)!);
    this.secs = [0];
    for (let i = 1; i < this.ticks.length; i++) this.secs.push(this.secs[i - 1] + ((this.ticks[i] - this.ticks[i - 1]) * this.tempos[i - 1]) / 1e6 / tpb);
  }
  /** bisect_right(arr, x) - 1, clamped at 0 */
  private idx(arr: number[], x: number) {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (x < arr[mid]) hi = mid;
      else lo = mid + 1;
    }
    return Math.max(0, lo - 1);
  }
  sec(tick: number) {
    const i = this.idx(this.ticks, tick);
    return this.secs[i] + ((tick - this.ticks[i]) * this.tempos[i]) / 1e6 / this.tpb;
  }
  tempoAtSec(t: number) {
    return this.tempos[this.idx(this.secs, t)];
  }
  tickAtSec(t: number) {
    const i = this.idx(this.secs, t);
    return this.ticks[i] + ((t - this.secs[i]) * 1e6 * this.tpb) / this.tempos[i];
  }
}

// ------------------------------------------------------------------------------------ lead parts

interface Track {
  index: number;
  name: string;
  channels: Set<number>;
  program: number | null;
  notes: TimedNote[];
}

export interface PartScore {
  key: string;
  name: string;
  trackIds: number[];
  channel: number;
  program: number | null;
  role: TimelinePart['role'];
  notes: TimedNote[];
  features: Record<string, number>;
  score: number;
  confidence: number;
}

function groupTracks(tracks: Track[]): Map<string, Track[]> {
  const groups = new Map<string, Track[]>();
  for (const t of tracks) {
    if (!t.notes.length) continue;
    const norm = t.name.toLowerCase().replace(/[\s_-]*\d+$/, '').trim() || `track ${t.index}`;
    const key = `${norm}|${t.program === null ? 'None' : t.program}|${t.channels.has(9) ? 9 : 0}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  return groups;
}

function bisectLeft(a: number[], x: number) {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m] < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}
function bisectRight(a: number[], x: number) {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (x < a[m]) hi = m;
    else lo = m + 1;
  }
  return lo;
}

function skylineRatio(notes: TimedNote[], all: TimedNote[]): number {
  const starts = all.map((n) => n.start);
  let hits = 0;
  for (const n of notes) {
    const lo = bisectLeft(starts, n.start - 2.0);
    const hi = bisectRight(starts, n.start + 0.03);
    let top = -Infinity;
    for (let i = lo; i < hi; i++) {
      const m = all[i];
      if (m.start <= n.start + 0.03 && m.keyUp > n.start + 0.01) top = Math.max(top, m.pitch);
    }
    if (top === -Infinity) top = n.pitch;
    if (n.pitch >= top) hits += 1;
  }
  return hits / notes.length;
}

function monophony(notes: TimedNote[]): number {
  if (notes.length < 2) return 1;
  let overlapping = 0;
  for (let i = 0; i + 1 < notes.length; i++) if (notes[i + 1].start < notes[i].keyUp - 0.03) overlapping += 1;
  return 1 - overlapping / (notes.length - 1);
}

const byStartPitch = (a: TimedNote, b: TimedNote) => a.start - b.start || a.pitch - b.pitch;

export function analyseParts(timed: TimedSmf): PartScore[] {
  const tracks: Track[] = timed.tracks.map((t) => ({ index: t.index, name: t.name, channels: t.channels, program: t.program, notes: t.notes }));
  const groups = groupTracks(tracks);
  const melodic: TimedNote[] = [];
  for (const ts of groups.values()) for (const t of ts) if (!t.channels.has(9)) melodic.push(...t.notes);
  melodic.sort((a, b) => a.start - b.start); // stable, like Python's sort by start

  const parts: PartScore[] = [];
  for (const [key, ts] of groups) {
    const notes = ts.flatMap((t) => t.notes).sort(byStartPitch);
    const name = ts[0].name;
    const lname = name.toLowerCase();
    const channel = Math.min(...ts.map((t) => (t.channels.size ? Math.min(...t.channels) : 0)));
    const program = ts[0].program;
    const isDrum = ts.some((t) => t.channels.has(9)) || has(lname, DRUM_KEYWORDS);
    let sum = 0;
    for (const n of notes) sum += n.pitch;
    const avg = sum / notes.length;
    const span = Math.max(...notes.map((n) => n.end)) - notes[0].start;
    const nps = notes.length / Math.max(span, 1);

    let role: PartScore['role'];
    if (isDrum) role = 'DRUMS';
    else if (has(lname, GUITAR_KEYWORDS)) role = 'GUITAR';
    else if (has(lname, BASS_KEYWORDS) || avg < 45) role = 'BASS';
    else if (has(lname, PIANO_KEYWORDS) || (program !== null && program <= 7)) role = 'PIANO';
    else role = 'OTHER';

    const features = {
      skyline: isDrum ? 0 : skylineRatio(notes, melodic),
      monophony: monophony(notes),
      register: Math.min(1, Math.max(0, (avg - 48) / 24)),
      density: 1 - Math.min(1, Math.abs(nps - 3) / 6),
      avg_pitch: pyRound(avg, 1),
      notes_per_sec: pyRound(nps, 2),
    };
    let prior = 0;
    if (role === 'PIANO') prior += 0.15;
    if (has(lname, LEAD_KEYWORDS)) prior += 0.2;
    if (role === 'GUITAR' || role === 'BASS') prior -= 0.25;
    const score = isDrum ? -1 : 0.38 * features.skyline + 0.2 * features.monophony + 0.22 * features.register + 0.08 * features.density + prior;
    parts.push({ key, name, trackIds: ts.map((t) => t.index), channel, program, role, notes, features, score: r4(score), confidence: 0 });
  }

  parts.sort((a, b) => b.score - a.score); // stable, descending
  if (parts.length) {
    const best = parts[0].score;
    const runner = parts.length > 1 ? parts[1].score : 0;
    for (const p of parts) p.confidence = pyRound(Math.max(0, Math.min(1, 0.5 + (p === parts[0] ? p.score - runner : p.score - best))), 3);
    if (parts[0].score > 0) parts[0].role = 'PIANO_LEAD';
  }
  return parts;
}

// ------------------------------------------------------------------------------------ timeline parts

function smooth(values: number[], dt: number, tau: number): number[] {
  if (!values.length) return values;
  const a = 1 - Math.exp(-dt / tau);
  const out = [...values];
  for (let i = 1; i < out.length; i++) out[i] = out[i - 1] + a * (out[i] - out[i - 1]);
  for (let i = out.length - 2; i >= 0; i--) out[i] = out[i + 1] + a * (out[i] - out[i + 1]);
  return out;
}

function beatsOf(tempo: TempoLookup, sigs: { sec: number; numerator: number; denominator: number }[], t0: number, t1: number) {
  const s = sigs.map((x) => [tempo.tickAtSec(x.sec), x.numerator, x.denominator] as const);
  const endTick = tempo.tickAtSec(t1);
  const beats: Timeline['beats'] = [];
  let bar = 0;
  s.forEach(([sigTick, num, den], i) => {
    const nextTick = i + 1 < s.length ? s[i + 1][0] : endTick + 1;
    const step = (tempo.tpb * 4) / den;
    let tick = sigTick;
    let k = 0;
    while (tick < nextTick && tick <= endTick) {
      if (k % num === 0) bar += 1;
      const t = tempo.sec(roundHalfEven(tick));
      if (t >= t0 - 1.0) beats.push({ t: r4(t), bar, beat: (k % num) + 1 });
      k += 1;
      tick += step;
    }
  });
  return beats;
}

function phrasesOf(notes: TimedNote[], tempo: TempoLookup): TimedNote[][] {
  const phrases: TimedNote[][] = [];
  let current: TimedNote[] = [];
  let lastUp = -1e9;
  let lastLen = 0;
  for (const n of notes) {
    const beat = tempo.tempoAtSec(n.start) / 1e6;
    const gap = n.start - lastUp;
    if (current.length && (gap > 0.9 * beat || (lastLen >= 1.75 * beat && gap > 0.15 * beat))) {
      phrases.push(current);
      current = [];
    }
    current.push(n);
    if (n.keyUp >= lastUp) {
      lastUp = n.keyUp;
      lastLen = n.keyUp - n.start;
    }
  }
  if (current.length) phrases.push(current);
  return phrases;
}

function dynamicsOf(notes: TimedNote[], t0: number, t1: number): number[] {
  const sigma = 0.6;
  const values: number[] = [];
  const steps = Math.trunc((t1 - t0) / DYN_STEP) + 1;
  for (let i = 0; i < steps; i++) {
    const t = t0 + i * DYN_STEP;
    let wsum = 0;
    let vsum = 0;
    for (const n of notes) {
      const d = t - n.start;
      const len = n.end - n.start;
      if (-3 * sigma < d && d < 3 * sigma + len) {
        const x = d > 0 ? Math.max(0, d - len) : d;
        const w = Math.exp(-(x ** 2) / (2 * sigma ** 2));
        wsum += w;
        vsum += (w * n.velocity) / 127;
      }
    }
    values.push(wsum > 0 ? (vsum / wsum) * Math.min(1, wsum) : 0);
  }
  const peak = Math.max(0, ...values) || 1;
  return values.map((v) => r4(v / peak));
}

function cameraOf(notes: TimedNote[], t0: number, t1: number): Timeline['camera'] {
  const times: number[] = [];
  let centers: number[] = [];
  let spans: number[] = [];
  let [loPrev, hiPrev] = notes.length ? [notes[0].pitch, notes[0].pitch] : [60, 72];
  const steps = Math.trunc((t1 - t0) / CAMERA_STEP) + 1;
  const first = notes.length ? notes[0].start : undefined;
  for (let i = 0; i < steps; i++) {
    const t = t0 + i * CAMERA_STEP;
    let window = notes.filter((n) => n.start < t + CAMERA_LOOKAHEAD && n.end > t - 0.3).map((n) => n.pitch);
    if (!window.length && first !== undefined && t < first) window = notes.filter((n) => n.start < first + CAMERA_LOOKAHEAD).map((n) => n.pitch);
    const [lo, hi] = window.length ? [Math.min(...window), Math.max(...window)] : [loPrev, hiPrev];
    loPrev = lo;
    hiPrev = hi;
    const span = Math.max(hi - lo + 2 * CAMERA_PAD, CAMERA_MIN_SPAN);
    times.push(t);
    centers.push((lo + hi) / 2);
    spans.push(Math.min(span, 88));
  }
  centers = smooth(centers, CAMERA_STEP, 0.9);
  spans = smooth(spans, CAMERA_STEP, 1.2);
  return times.map((t, i) => {
    const s = spans[i];
    const c = Math.min(Math.max(centers[i], 21 + s / 2), 108 - s / 2);
    return { t: r4(t), center: r4(c), span: r4(s) };
  });
}

/** zlib.crc32 */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function titleFromStem(stem: string): string {
  return stem
    .replace(/_(piano_)?lead$/i, '')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

// ------------------------------------------------------------------------------------ builder

export interface BuildOptions {
  /** choose the parts to include instead of the lead / all-but-drums rule (instrument views) */
  pick?: (parts: PartScore[]) => PartScore[];
  /** rewrite each note (e.g. drum notes to their kit piece) and keep its MIDI channel */
  mapNote?: (n: TimedNote, p: PartScore) => { pitch: number; channel?: number; bends?: { t: number; semitones: number }[] } | null;
  instrument?: Timeline['meta']['instrument'];
}

export function buildPerformanceTimeline(bytes: Uint8Array | ArrayBuffer, fileName: string, selection: Selection = 'lead', opts: BuildOptions = {}): Timeline {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const smf: ParsedSmf = parseSmf(data);
  const timed = smfToSeconds(smf);
  const tempo = new TempoLookup(smf.ticksPerBeat, smf.tempoEvents);
  const parts = analyseParts(timed);
  if (!parts.length) throw new Error('MIDI file contains no notes');

  const lead = parts[0];
  const included = opts.pick ? opts.pick(parts) : selection === 'lead' ? [lead] : parts.filter((p) => p.role !== 'DRUMS');
  if (!included.length) throw new Error('No matching part in this MIDI file');
  const mapped = new Map<TimedNote, { pitch: number; channel?: number; bends?: { t: number; semitones: number }[] }>();
  const tagged = included
    .flatMap((p) =>
      p.notes.flatMap((n) => {
        if (!opts.mapNote) return [{ n, p }];
        const m = opts.mapNote(n, p);
        if (!m) return [];
        mapped.set(n, m);
        return [{ n, p }];
      }),
    )
    .sort((a, b) => byStartPitch(a.n, b.n));
  const notes = tagged.map((x) => x.n);
  const first = notes[0].start;
  const last = Math.max(...notes.map((n) => n.end));
  const trimStart = first > LEAD_IN + 1.5 ? Math.max(0, first - LEAD_IN) : 0;
  const trimEnd = last + TAIL;

  const phrases = phrasesOf(notes, tempo);
  const phraseOf = new Map<TimedNote, number>();
  phrases.forEach((ph, pid) => ph.forEach((n) => phraseOf.set(n, pid)));
  const noteId = new Map<TimedNote, number>();
  const noteRows = tagged.map(({ n, p }, i) => {
    noteId.set(n, i);
    const m = mapped.get(n);
    const row = { id: i, pitch: m ? m.pitch : n.pitch, start: r4(n.start), end: r4(n.end), keyUp: r4(n.keyUp), velocity: n.velocity, hand: (p === lead || opts.pick ? 'R' : 'L') as 'R' | 'L', part: p.key, phraseId: phraseOf.get(n)!, track: n.trackIndex };
    return { ...row, ...(m?.channel !== undefined ? { channel: m.channel } : {}), ...(m?.bends ? { bends: m.bends.map((b) => ({ t: r4(b.t), semitones: b.semitones })) } : {}) };
  });

  const phraseRows: Timeline['phrases'] = [];
  const cues: TimelineCue[] = [];
  phrases.forEach((ph, pid) => {
    let peak = ph[0];
    for (const n of ph) if (n.velocity > peak.velocity || (n.velocity === peak.velocity && n.start < peak.start)) peak = n;
    phraseRows.push({ id: pid, start: r4(ph[0].start), end: r4(Math.max(...ph.map((n) => n.end))), peakVelocity: peak.velocity, peakNoteId: noteId.get(peak)! });
    cues.push({ t: r4(ph[0].start), kind: 'phraseStart', intensity: r4(ph[0].velocity / 127) });
    cues.push({ t: r4(peak.start), kind: 'shockwave', intensity: r4(peak.velocity / 127), noteId: noteId.get(peak)! });
  });
  for (const n of notes) if (n.velocity >= 110) cues.push({ t: r4(n.start), kind: 'flare', intensity: r4(Math.min(1, (n.velocity - 100) / 27)), noteId: noteId.get(n)! });

  const dynamics = dynamicsOf(notes, trimStart, trimEnd);
  let peakI = 0;
  dynamics.forEach((v, i) => v > dynamics[peakI] && (peakI = i));
  const peakT = trimStart + peakI * DYN_STEP;
  let climax = notes[0];
  for (const n of notes) if (Math.abs(n.start - peakT) < Math.abs(climax.start - peakT)) climax = n;
  cues.push({ t: r4(climax.start), kind: 'climax', intensity: 1, noteId: noteId.get(climax)! });
  cues.sort((a, b) => a.t - b.t || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));

  const sigs = timed.timeSignatures;
  const { numerator: num, denominator: den } = sigs[0];
  const bpm = 60e6 / tempo.tempoAtSec(first);
  const pitches = noteRows.map((n) => n.pitch);
  const key = timed.key;
  const tonic = key ? (TONIC_PC[key.endsWith('m') ? key.slice(0, -1) : key] ?? null) : null;
  const stem = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');

  return {
    version: TIMELINE_VERSION,
    meta: {
      title: titleFromStem(stem),
      sourceFile: fileName.replace(/^.*[\\/]/, ''),
      durationSec: r4(timed.durationSec),
      trimStart: r4(trimStart),
      trimEnd: r4(trimEnd),
      firstNote: r4(first),
      lastNote: r4(last),
      bpm: pyRound(bpm, 2),
      timeSig: [num, den],
      key,
      keyTonicPc: tonic,
      pitchMin: Math.min(...pitches),
      pitchMax: Math.max(...pitches),
      noteCount: notes.length,
      selection,
      ...(opts.instrument ? { instrument: opts.instrument } : {}),
    },
    parts: parts.map((p) => ({
      id: p.key,
      name: p.name,
      role: p.role,
      trackIds: p.trackIds,
      noteCount: p.notes.length,
      score: p.score,
      confidence: p.confidence,
      features: p.features,
      included: included.includes(p),
    })),
    notes: noteRows,
    beats: beatsOf(tempo, sigs, trimStart, trimEnd),
    phrases: phraseRows,
    dynamics: { t0: r4(trimStart), dt: DYN_STEP, values: dynamics },
    camera: cameraOf(notes, trimStart, trimEnd),
    cues,
    seed: crc32(data),
  };
}
