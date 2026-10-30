/**
 * Performance Timeline contract (score.json), produced by services/analyzer/src/analyzer/timeline.py.
 * Bump TIMELINE_VERSION in both places when the shape changes.
 */
export const TIMELINE_VERSION = 1;

export interface TimelineNote {
  id: number;
  pitch: number;
  start: number;
  /** visual/audible end, extended by the sustain pedal */
  end: number;
  /** when the key was physically released */
  keyUp: number;
  velocity: number;
  hand: 'L' | 'R';
  part: string;
  phraseId: number;
  /** the MIDI track the note came from (files that keep one phrase per track use it for sections) */
  track?: number;
  /** the MIDI channel, kept for instrument views (a MIDI guitar sends one channel per string) */
  channel?: number;
  /** guitar views: pitch bends while the note sounds (song seconds, semitones) */
  bends?: { t: number; semitones: number }[];
}

export interface TimelinePart {
  id: string;
  name: string;
  role: 'PIANO_LEAD' | 'PIANO' | 'GUITAR' | 'BASS' | 'DRUMS' | 'OTHER';
  trackIds: number[];
  noteCount: number;
  score: number;
  confidence: number;
  features: Record<string, number>;
  included: boolean;
}

export type CueKind = 'phraseStart' | 'shockwave' | 'flare' | 'climax';

export interface TimelineCue {
  t: number;
  kind: CueKind;
  intensity: number;
  noteId?: number;
}

export interface Timeline {
  version: number;
  meta: {
    title: string;
    sourceFile: string;
    durationSec: number;
    trimStart: number;
    trimEnd: number;
    firstNote: number;
    lastNote: number;
    bpm: number;
    timeSig: [number, number];
    key: string | null;
    keyTonicPc: number | null;
    pitchMin: number;
    pitchMax: number;
    noteCount: number;
    selection: 'lead' | 'all';
    /** set when the timeline was built for an instrument view; absent = piano */
    instrument?: 'piano' | 'guitar' | 'drums';
  };
  parts: TimelinePart[];
  notes: TimelineNote[];
  beats: { t: number; bar: number; beat: number }[];
  phrases: { id: number; start: number; end: number; peakVelocity: number; peakNoteId: number }[];
  dynamics: { t0: number; dt: number; values: number[] };
  camera: { t: number; center: number; span: number }[];
  cues: TimelineCue[];
  seed: number;
  /** manual "drop" markers (song seconds) for Performance Mode suspense/release; optional (P4.3) */
  drops?: number[];
}

export function assertTimeline(value: unknown): Timeline {
  const t = value as Timeline;
  if (!t || typeof t !== 'object' || t.version !== TIMELINE_VERSION || !Array.isArray(t.notes) || !t.meta) {
    throw new Error(`Unsupported timeline (expected version ${TIMELINE_VERSION})`);
  }
  return t;
}

export * from './v2';

export * from './lesson';
