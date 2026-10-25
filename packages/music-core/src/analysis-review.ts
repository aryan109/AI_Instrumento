/**
 * Reviewing the song analysis (plan P5.3). The analyzer's output (services/analyzer, "analysis-1")
 * is never edited in place: the learner's accept / edit / reject decisions live in a separate
 * `AnalysisReview`, applied on top. So
 *   - re-running the analysis (a new analyzer version, or `force`) never overwrites a correction,
 *   - "revert" just deletes a decision and the analysis value shows again,
 *   - an accepted value that a later analysis changes is kept, and flagged so the learner can look.
 */

export interface ChordValue {
  root: number;
  quality: 'maj' | 'min' | 'dim';
}

export interface KeyValue {
  tonicPc: number;
  mode: 'major' | 'minor';
}

export interface SectionValue {
  label: string;
  startBar: number;
  endBar: number;
}

/** the analyzer service's result (the subset the app reads) */
export interface SongAnalysis {
  version: string;
  sourceHash: string;
  selection?: 'lead' | 'all';
  key: { best: KeyValue & { name: string; r: number }; candidates: (KeyValue & { name: string; r: number })[]; confidence: number; conflict?: { lead: KeyValue & { name: string }; leadConfidence: number; accompaniment?: KeyValue & { name: string }; accompanimentConfidence?: number; resolvedBy?: 'fileKey' } };
  meter: { numerator: number; denominator: number; fromFile: boolean; confidence: number };
  bpm: number;
  /** 'estimate': beats, metre and bar 1 were found from the playing, not the file's tempo map */
  grid?: 'file' | 'estimate';
  beats?: number[];
  tempoConfidence?: number;
  bars: { bar: number; start: number; end: number }[];
  chords: { bar: number; start: number; end: number; chord: (ChordValue & { name: string; roman?: string | null; score: number }) | null; confidence: number; candidates: (ChordValue & { name: string; score: number })[] }[];
  sections: (SectionValue & { start: number; end: number; confidence: number })[];
  /** repeated melodic figures in the top voice (same intervals and rhythm, any pitch) */
  motifs?: { notes: number; occurrences: { start: number; bar: number; pitch: number }[]; transposed: boolean; confidence: number }[];
  mood: { tag: string; confidence: number; evidence: string }[];
  raga: { candidate: true; note: string; confidence: number; influences: { raga: string; sa: string; saPc: number; scaleMatch: number; score: number }[] };
}

export type DecisionStatus = 'accepted' | 'edited' | 'rejected';

export interface Decision<T> {
  status: DecisionStatus;
  /** the value the learner accepted or typed (absent when rejected) */
  value?: T;
  at: number;
}

export interface AnalysisReview {
  songId: string;
  /** what the decisions were made against */
  basedOn: { sourceHash: string; version: string };
  key?: Decision<KeyValue>;
  /** by bar number */
  chords: Record<number, Decision<ChordValue | null>>;
  /** edited sections replace the analysis' list as a whole */
  sections?: Decision<SectionValue[]>;
  /** by tag */
  mood: Record<string, Decision<true>>;
  raga?: Decision<{ raga: string; saPc: number }>;
  updatedAt: number;
}

export type ReviewSource = 'analysis' | 'user';

export interface Reviewed<T> {
  /** what the app should use (null when rejected or nothing was found) */
  value: T | null;
  /** the analyzer's own value, for "revert" and comparison */
  analysis: T | null;
  confidence: number;
  source: ReviewSource;
  status: DecisionStatus | 'pending';
  /** the learner accepted or edited it, and the current analysis now says something else */
  changedSinceReview: boolean;
}

export interface ReviewedAnalysis {
  key: Reviewed<KeyValue>;
  chords: (Reviewed<ChordValue> & { bar: number; start: number; end: number })[];
  sections: Reviewed<SectionValue[]>;
  mood: (Reviewed<string> & { evidence: string })[];
  raga: Reviewed<{ raga: string; saPc: number }> & { note: string; influences: SongAnalysis['raga']['influences'] };
}

export const PITCH_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY_MAJOR = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY_MINOR = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];

export const keyName = (k: KeyValue) => `${(k.mode === 'major' ? KEY_MAJOR : KEY_MINOR)[((k.tonicPc % 12) + 12) % 12]} ${k.mode}`;
export const chordName = (c: ChordValue) => PITCH_NAMES[((c.root % 12) + 12) % 12] + (c.quality === 'min' ? 'm' : c.quality === 'dim' ? 'dim' : '');

/** "Am", "F#", "Bbdim", "C#m" → value (null when it is not a chord name) */
export function parseChordName(s: string): ChordValue | null {
  const m = /^\s*([A-Ga-g])([#b]?)(m|min|dim|°)?\s*$/.exec(s);
  if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase() as 'C'];
  const root = (base + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12;
  const quality = m[3] === 'dim' || m[3] === '°' ? 'dim' : m[3] ? 'min' : 'maj';
  return { root, quality };
}

export function emptyReview(songId: string, a: Pick<SongAnalysis, 'sourceHash' | 'version'>): AnalysisReview {
  return { songId, basedOn: { sourceHash: a.sourceHash, version: a.version }, chords: {}, mood: {}, updatedAt: 0 };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function resolve<T>(analysis: T | null, confidence: number, d: Decision<T> | undefined): Reviewed<T> {
  if (!d) return { value: analysis, analysis, confidence, source: 'analysis', status: 'pending', changedSinceReview: false };
  if (d.status === 'rejected') return { value: null, analysis, confidence, source: 'user', status: 'rejected', changedSinceReview: false };
  const value = (d.value ?? analysis) as T | null;
  return { value, analysis, confidence: 1, source: 'user', status: d.status, changedSinceReview: !same(value, analysis) && d.status === 'accepted' };
}

export function applyReview(a: SongAnalysis, review?: AnalysisReview): ReviewedAnalysis {
  const r = review ?? emptyReview('', a);
  const sections = a.sections.map(({ label, startBar, endBar }) => ({ label, startBar, endBar }));
  const top = a.raga.influences[0];
  return {
    key: resolve<KeyValue>({ tonicPc: a.key.best.tonicPc, mode: a.key.best.mode }, a.key.confidence, r.key),
    chords: a.chords.map((c) => ({
      bar: c.bar,
      start: c.start,
      end: c.end,
      ...resolve<ChordValue>(c.chord ? { root: c.chord.root, quality: c.chord.quality } : null, c.confidence, r.chords[c.bar] as Decision<ChordValue> | undefined),
    })),
    sections: resolve<SectionValue[]>(sections, Math.min(...a.sections.map((s) => s.confidence), 1), r.sections),
    mood: a.mood.map((m) => ({ ...resolve<string>(m.tag, m.confidence, r.mood[m.tag] ? { ...r.mood[m.tag], value: m.tag } : undefined), evidence: m.evidence })),
    raga: {
      ...resolve(top ? { raga: top.raga, saPc: top.saPc } : null, a.raga.confidence, r.raga),
      note: a.raga.note,
      influences: a.raga.influences,
    },
  };
}

// ------------------------------------------------------------------------ edits (pure, immutable)

type Target = { kind: 'key' } | { kind: 'chord'; bar: number } | { kind: 'sections' } | { kind: 'mood'; tag: string } | { kind: 'raga' };

function setDecision(review: AnalysisReview, t: Target, d: Decision<unknown> | undefined, now: number): AnalysisReview {
  const next: AnalysisReview = { ...review, chords: { ...review.chords }, mood: { ...review.mood }, updatedAt: now };
  const slot: Record<string, unknown> = t.kind === 'chord' ? next.chords : t.kind === 'mood' ? next.mood : (next as unknown as Record<string, unknown>);
  const field = t.kind === 'chord' ? String(t.bar) : t.kind === 'mood' ? t.tag : t.kind;
  if (d) slot[field] = d;
  else delete slot[field];
  return next;
}

/** accept the analysis' current value (it is stored, so a later re-analysis cannot change it silently) */
export const accept = <T>(review: AnalysisReview, t: Target, current: T, now = Date.now()) => setDecision(review, t, { status: 'accepted', value: current, at: now }, now);
export const edit = <T>(review: AnalysisReview, t: Target, value: T, now = Date.now()) => setDecision(review, t, { status: 'edited', value, at: now }, now);
export const reject = (review: AnalysisReview, t: Target, now = Date.now()) => setDecision(review, t, { status: 'rejected', at: now }, now);
/** forget the decision: the analysis value shows again */
export const revert = (review: AnalysisReview, t: Target, now = Date.now()) => setDecision(review, t, undefined, now);

export function decisionCount(r?: AnalysisReview): number {
  if (!r) return 0;
  return Object.keys(r.chords).length + Object.keys(r.mood).length + (r.key ? 1 : 0) + (r.sections ? 1 : 0) + (r.raga ? 1 : 0);
}

// ------------------------------------------------------------------------ sections in song time

/** song-seconds start of each section (bar starts from the analysis grid) */
export function sectionStartTimes(a: Pick<SongAnalysis, 'bars'>, sections: SectionValue[]): number[] {
  const byBar = new Map(a.bars.map((b) => [b.bar, b.start]));
  return sections.map((s) => byBar.get(s.startBar)).filter((t): t is number => t !== undefined);
}

/** split a section at `bar` (it becomes the start of a new section with a fresh label) */
export function splitSectionAt(sections: SectionValue[], bar: number): SectionValue[] {
  const i = sections.findIndex((s) => bar > s.startBar && bar <= s.endBar);
  if (i < 0) return sections;
  const used = new Set(sections.map((s) => s.label));
  let label = 'A';
  while (used.has(label)) label = String.fromCharCode(label.charCodeAt(0) + 1);
  const s = sections[i];
  return [...sections.slice(0, i), { ...s, endBar: bar - 1 }, { label, startBar: bar, endBar: s.endBar }, ...sections.slice(i + 1)];
}

/** merge section i with the one after it (keeps the first one's label) */
export function mergeSectionWithNext(sections: SectionValue[], i: number): SectionValue[] {
  if (i < 0 || i + 1 >= sections.length) return sections;
  return [...sections.slice(0, i), { ...sections[i], endBar: sections[i + 1].endBar }, ...sections.slice(i + 2)];
}

export function relabelSection(sections: SectionValue[], i: number, label: string): SectionValue[] {
  const clean = label.trim().slice(0, 12) || sections[i]?.label;
  return sections.map((s, k) => (k === i ? { ...s, label: clean } : s));
}
