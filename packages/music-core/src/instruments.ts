/**
 * Instruments in a MIDI file (guitar and drum views): which part is piano, guitar, bass or drums,
 * from the channel (10 = drums), the General MIDI program family, the track name, and how the
 * notes are played — a MIDI guitar in "mono mode" sends each string on its own channel, so a part
 * spread over 4–6 channels whose ranges climb in string order is a guitar. Then a timeline for one
 * instrument: drum notes become their kit piece (an e-kit's snare may send 38 or 40), guitar notes
 * keep their channel so the strings can be read back.
 */
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';
import { analyseParts, buildPerformanceTimeline, type PartScore } from './performance-timeline';
import { parseSmf, smfToSeconds } from './smf-parser';
import { LANE_NOTE, laneOf } from './drums';
import { TUNING, MAX_FRET, leadTab, fitToGuitar } from './guitar';

export type Instrument = 'piano' | 'guitar' | 'bass' | 'drums' | 'other';
export type ViewInstrument = 'piano' | 'guitar' | 'drums';

export interface InstrumentGuess {
  instrument: Instrument;
  confidence: number;
  why: string;
  /** a MIDI guitar sending one channel per string */
  perStringChannels?: boolean;
}

const has = (s: string, words: string[]) => words.some((w) => s.includes(w));
const GUITAR_WORDS = ['guitar', 'gtr', 'strum', 'nylon', 'acoustic', 'electric', 'dist', 'overdrive', 'clean'];
const BASS_WORDS = ['bass', 'fretless'];
const DRUM_WORDS = ['drum', 'percussion', 'kit', 'hihat', 'hi-hat', 'cymbal', 'snare', 'kick', 'tom', 'beat'];
const PIANO_WORDS = ['piano', 'grand', 'keys', 'keyboard', 'rhodes', 'epiano', 'upright'];

/** GM program families (0-based) */
export function programFamily(program: number | null): Instrument | null {
  if (program === null) return null;
  if (program <= 7) return 'piano';
  if (program >= 24 && program <= 31) return 'guitar';
  if (program >= 32 && program <= 39) return 'bass';
  if (program >= 112 && program <= 119) return 'drums'; // percussive (taiko, synth drum …)
  return 'other';
}

/** one channel per string: 4+ channels, each mostly inside one string's reach, ordered low → high */
export function looksPerString(notes: { pitch: number; channel: number }[]): boolean {
  const by = new Map<number, number[]>();
  for (const n of notes) by.set(n.channel, [...(by.get(n.channel) ?? []), n.pitch]);
  if (by.size < 4 || by.size > 6) return false;
  const chans = [...by.keys()].sort((a, b) => a - b);
  const lows = chans.map((c) => Math.min(...by.get(c)!));
  const spans = chans.map((c) => Math.max(...by.get(c)!) - Math.min(...by.get(c)!));
  // every channel stays within a string's frets, and the channels climb with the strings
  return spans.every((s) => s <= 24) && lows.every((l, i) => i === 0 || l >= lows[i - 1] - 2) && lows[lows.length - 1] - lows[0] >= 9;
}

export function classifyPart(p: Pick<PartScore, 'name' | 'program' | 'role' | 'notes'>): InstrumentGuess {
  const name = p.name.toLowerCase();
  const onDrumChannel = p.notes.some((n) => n.channel === 9);
  if (onDrumChannel) return { instrument: 'drums', confidence: 0.97, why: 'plays on MIDI channel 10 (drums)' };
  const perString = looksPerString(p.notes);
  if (perString) return { instrument: 'guitar', confidence: 0.85, why: 'one MIDI channel per string, like a MIDI guitar', perStringChannels: true };
  const fam = programFamily(p.program);
  if (fam && fam !== 'other') return { instrument: fam, confidence: 0.9, why: `General MIDI instrument ${p.program! + 1} (${fam})` };
  if (has(name, DRUM_WORDS)) return { instrument: 'drums', confidence: 0.75, why: `the track is called “${p.name}”` };
  if (has(name, BASS_WORDS)) return { instrument: 'bass', confidence: 0.75, why: `the track is called “${p.name}”` };
  if (has(name, GUITAR_WORDS)) return { instrument: 'guitar', confidence: 0.75, why: `the track is called “${p.name}”` };
  if (has(name, PIANO_WORDS)) return { instrument: 'piano', confidence: 0.75, why: `the track is called “${p.name}”` };
  // from the notes alone: low and single-line = bass; otherwise the analyser's role
  const avg = p.notes.reduce((a, n) => a + n.pitch, 0) / Math.max(1, p.notes.length);
  if (avg < 45) return { instrument: 'bass', confidence: 0.5, why: 'plays low notes' };
  if (p.role === 'PIANO' || p.role === 'PIANO_LEAD') return { instrument: 'piano', confidence: 0.5, why: 'a melodic part (no instrument named)' };
  return { instrument: 'other', confidence: 0.4, why: 'no instrument named' };
}

export interface InstrumentPart extends InstrumentGuess {
  id: string;
  name: string;
  noteCount: number;
}

function partsOf(bytes: Uint8Array): PartScore[] {
  return analyseParts(smfToSeconds(parseSmf(bytes)));
}

/** every part of a file with its instrument */
export function instrumentParts(bytes: Uint8Array | ArrayBuffer): InstrumentPart[] {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return partsOf(data).map((p) => ({ id: p.key, name: p.name, noteCount: p.notes.length, ...classifyPart(p) }));
}

/**
 * A timeline for one instrument view. Guitar: the guitar parts, else the lead melody (to play it
 * on guitar); drums: the drum parts with every note turned into its kit piece's note. `partId`
 * picks one part instead.
 */
export function instrumentTimeline(bytes: Uint8Array | ArrayBuffer, fileName: string, instrument: 'guitar' | 'drums', partId?: string): Timeline {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const guesses = new Map<string, InstrumentGuess>();
  const pick = (parts: PartScore[]) => {
    for (const p of parts) guesses.set(p.key, classifyPart(p));
    if (partId) return parts.filter((p) => p.key === partId);
    const mine = parts.filter((p) => guesses.get(p.key)!.instrument === instrument);
    if (mine.length || instrument === 'drums') return mine;
    return parts.slice(0, 1); // no guitar part: the lead melody, played on guitar
  };
  const tl = buildPerformanceTimeline(data, fileName, 'all', {
    pick,
    instrument,
    mapNote: (n, p) => {
      if (instrument === 'drums') {
        const lane = laneOf(n.pitch);
        return lane ? { pitch: LANE_NOTE[lane] } : null; // notes no kit piece uses are left out
      }
      const bends = n.bends ? { bends: n.bends } : {};
      return guesses.get(p.key)?.perStringChannels ? { pitch: n.pitch, channel: n.channel, ...bends } : { pitch: n.pitch, ...bends };
    },
  });
  if (instrument === 'guitar') {
    // a piano melody may sit outside the guitar: move it by octaves (same notes, playable)
    const fitted = fitToGuitar(tl.notes);
    const pitches = fitted.map((n) => n.pitch);
    return { ...tl, notes: fitted, meta: { ...tl.meta, pitchMin: Math.min(...pitches), pitchMax: Math.max(...pitches) } };
  }
  return tl;
}

/** the instruments a file has a view for (piano always) */
export function availableViews(parts: InstrumentPart[]): ViewInstrument[] {
  const out: ViewInstrument[] = ['piano', 'guitar'];
  if (parts.some((p) => p.instrument === 'drums')) out.push('drums');
  return out;
}

export interface Fingered {
  id: number;
  string: number;
  fret: number;
}

/**
 * Where each note of a guitar timeline is played. With one channel per string (a MIDI guitar) the
 * channels are the strings, lowest channel = low E; otherwise positions are chosen for little hand
 * movement (guitar.ts leadTab). Pure, so the view and the exported video agree.
 */
export function fingerGuitar(notes: TimelineNote[]): Map<number, Fingered> {
  const out = new Map<number, Fingered>();
  const chans = [...new Set(notes.map((n) => n.channel).filter((c): c is number => c !== undefined))].sort((a, b) => a - b);
  const perString = chans.length >= 4 && chans.length <= 6;
  const rest: TimelineNote[] = [];
  for (const n of notes) {
    if (perString && n.channel !== undefined) {
      // 6 channels = 6 strings; fewer: the top strings (a melody rarely uses the low E)
      const s = chans.indexOf(n.channel) + (6 - chans.length);
      const fret = n.pitch - TUNING[s];
      if (fret >= 0 && fret <= 24) {
        out.set(n.id, { id: n.id, string: s, fret });
        continue;
      }
    }
    rest.push(n);
  }
  const tab = leadTab(rest.map((n) => ({ tick: Math.round(n.start * 1000), dur: Math.max(1, Math.round((n.end - n.start) * 1000)), pitch: n.pitch, velocity: n.velocity, id: n.id })) as never);
  // leadTab keeps extra fields: match back by id
  for (const t of tab as unknown as (Fingered & { pitch: number })[]) out.set(t.id, { id: t.id, string: t.string, fret: Math.min(t.fret, MAX_FRET + 9) });
  return out;
}
