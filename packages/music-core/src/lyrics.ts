/**
 * Lyrics (plan C6.2): LRC import, a lyric track in musical time, and alignment edits.
 *
 * The lyric track is separate from the notes and stored in **ticks** (LYRIC_PPQ per beat, counted
 * from the start of the file), so it follows the music when the tempo changes (steady-tempo mode,
 * slower practice) and editing lyrics can never move a note. Seconds only appear at the edges:
 * when importing an LRC file (its timestamps are seconds) and when drawing a frame.
 */
import { BeatClock } from './notation';

export const LYRIC_PPQ = 480;

export interface LrcWord {
  time: number;
  text: string;
}
export interface LrcLine {
  /** seconds, offset tag already applied */
  time: number;
  text: string;
  /** enhanced LRC word timings (<mm:ss.xx>), when present */
  words?: LrcWord[];
}
export interface LrcFile {
  lines: LrcLine[];
  meta: { title?: string; artist?: string; album?: string; by?: string; offsetMs: number };
  /** lines that were skipped, with the reason */
  warnings: string[];
}

const STAMP = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

function seconds(min: string, sec: string, frac?: string): number {
  const f = frac ? Number(frac) / 10 ** frac.length : 0;
  return Number(min) * 60 + Number(sec) + f;
}

/**
 * Parse LRC text. Handles: several timestamps on one line ([00:12.00][00:45.50]text), the
 * [offset:±ms] tag (positive = lyrics shown earlier), [mm:ss], [mm:ss.x], [mm:ss.xxx] and
 * [mm:ss:xx], enhanced word timings (<mm:ss.xx>word), metadata tags, BOM, CRLF and blank lines.
 */
export function parseLrc(text: string): LrcFile {
  const meta: LrcFile['meta'] = { offsetMs: 0 };
  const raw: LrcLine[] = [];
  const warnings: string[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  lines.forEach((line, n) => {
    const l = line.trim();
    if (!l) return;
    const tag = /^\[(ti|ar|al|by|offset|length|re|ve|au):(.*)\]$/i.exec(l);
    if (tag) {
      const key = tag[1].toLowerCase();
      const value = tag[2].trim();
      if (key === 'offset') {
        const ms = Number(value);
        if (Number.isFinite(ms)) meta.offsetMs = ms;
        else warnings.push(`line ${n + 1}: offset "${value}" is not a number`);
      } else if (key === 'ti') meta.title = value;
      else if (key === 'ar') meta.artist = value;
      else if (key === 'al') meta.album = value;
      else if (key === 'by') meta.by = value;
      return;
    }
    const stamps: number[] = [];
    let rest = l;
    let m: RegExpExecArray | null;
    while ((m = STAMP.exec(rest))) {
      stamps.push(seconds(m[1], m[2], m[3]));
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) {
      warnings.push(`line ${n + 1}: no timestamp, skipped`);
      return;
    }
    // enhanced LRC: <mm:ss.xx> before each word; the line text is the words joined
    const words: LrcWord[] = [];
    if (WORD.test(rest)) {
      WORD.lastIndex = 0;
      const parts = rest.split(WORD);
      // parts: [lead, min, sec, frac, text, min, sec, frac, text, ...]
      for (let i = 1; i + 3 < parts.length; i += 4) {
        const t = seconds(parts[i], parts[i + 1], parts[i + 2]);
        const w = (parts[i + 3] ?? '').trim();
        if (w) words.push({ time: t, text: w });
      }
      rest = words.map((w) => w.text).join(' ');
    }
    const textOut = rest.trim();
    for (const t of stamps) raw.push({ time: t, text: textOut, ...(words.length ? { words: words.map((w) => ({ ...w })) } : {}) });
  });
  // LRC offset: positive values make the lyrics appear sooner
  const shift = meta.offsetMs / 1000;
  const out = raw
    .map((l) => ({ ...l, time: Math.max(0, l.time - shift), ...(l.words ? { words: l.words.map((w) => ({ ...w, time: Math.max(0, w.time - shift) })) } : {}) }))
    .sort((a, b) => a.time - b.time);
  return { lines: out, meta, warnings };
}

// ------------------------------------------------------------------ the lyric track (ticks)

export interface LyricWord {
  tick: number;
  text: string;
}
export interface LyricLine {
  id: string;
  tick: number;
  text: string;
  words?: LyricWord[];
}
export interface LyricTrack {
  version: 1;
  lines: LyricLine[];
  /** where the words came from */
  source: 'lrc' | 'typed';
  /** the learner confirmed they may use these lyrics (shown on import and on export) */
  rightsAcknowledged: boolean;
  meta?: { title?: string; artist?: string };
}

interface GridLike {
  beats: { t: number; bar: number; beat: number }[];
  meta: { bpm: number; timeSig: number[] };
}

/**
 * Seconds ↔ ticks for a timeline. Ticks count beats from the start of the file (bar 1, beat 1), so
 * the same tick lands on the same beat in the original and the steady-tempo timeline.
 */
export function tickClock(tl: GridLike) {
  const clock = new BeatClock(tl.beats, tl.meta.bpm);
  const num = tl.meta.timeSig[0] || 4;
  const b0 = tl.beats[0];
  const offset = b0 ? (b0.bar - 1) * num + (b0.beat - 1) : 0;
  return {
    toTick: (t: number) => Math.round((clock.toBeats(t) + offset) * LYRIC_PPQ),
    toSeconds: (tick: number) => clock.toSeconds(tick / LYRIC_PPQ - offset),
    /** first tick of a bar */
    barTick: (bar: number) => (bar - 1) * num * LYRIC_PPQ,
    barOf: (tick: number) => Math.floor(tick / LYRIC_PPQ / num) + 1,
  };
}

let seq = 0;
const lineId = () => `l${Date.now().toString(36)}${(seq++).toString(36)}`;

export function lrcToTrack(lrc: LrcFile, tl: GridLike, rightsAcknowledged: boolean): LyricTrack {
  const c = tickClock(tl);
  return {
    version: 1,
    source: 'lrc',
    rightsAcknowledged,
    meta: { title: lrc.meta.title, artist: lrc.meta.artist },
    lines: lrc.lines.map((l) => ({
      id: lineId(),
      tick: c.toTick(l.time),
      text: l.text,
      ...(l.words ? { words: l.words.map((w) => ({ tick: c.toTick(w.time), text: w.text })) } : {}),
    })),
  };
}

/** plain text (one lyric line per text line), not yet aligned: spread one line per bar from `startBar` */
export function textToTrack(text: string, tl: GridLike, startBar: number, rightsAcknowledged: boolean): LyricTrack {
  const c = tickClock(tl);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return { version: 1, source: 'typed', rightsAcknowledged, lines: lines.map((t, i) => ({ id: lineId(), tick: c.barTick(startBar + i), text: t })) };
}

const sortLines = (lines: LyricLine[]) => [...lines].sort((a, b) => a.tick - b.tick);

/** move one line (and its words, keeping their spacing) to a new tick */
export function moveLine(track: LyricTrack, id: string, tick: number): LyricTrack {
  return {
    ...track,
    lines: sortLines(
      track.lines.map((l) => {
        if (l.id !== id) return l;
        const d = Math.max(0, tick) - l.tick;
        return { ...l, tick: l.tick + d, ...(l.words ? { words: l.words.map((w) => ({ ...w, tick: w.tick + d })) } : {}) };
      }),
    ),
  };
}

/** drag-and-drop target: put a line on the first beat of a bar */
export function moveLineToBar(track: LyricTrack, id: string, bar: number, tl: GridLike): LyricTrack {
  return moveLine(track, id, tickClock(tl).barTick(bar));
}

/** shift every line (e.g. "lyrics are half a beat late") */
export function shiftTrack(track: LyricTrack, ticks: number): LyricTrack {
  return { ...track, lines: track.lines.map((l) => ({ ...l, tick: Math.max(0, l.tick + ticks), ...(l.words ? { words: l.words.map((w) => ({ ...w, tick: Math.max(0, w.tick + ticks) })) } : {}) })) };
}

export function editLineText(track: LyricTrack, id: string, text: string): LyricTrack {
  // edited text no longer matches the word timings, so they are dropped for that line
  return { ...track, lines: track.lines.map((l) => (l.id === id ? { id: l.id, tick: l.tick, text: text.slice(0, 300) } : l)) };
}

export function removeLine(track: LyricTrack, id: string): LyricTrack {
  return { ...track, lines: track.lines.filter((l) => l.id !== id) };
}

/**
 * Tap-to-sync: while the song plays, each tap stamps the next line at the current time.
 * Returns the new track and the index of the line to tap next.
 */
export function tapLine(track: LyricTrack, index: number, seconds: number, tl: GridLike): { track: LyricTrack; next: number } {
  const lines = track.lines;
  if (index < 0 || index >= lines.length) return { track, next: index };
  const tick = tickClock(tl).toTick(seconds);
  const prev = index > 0 ? lines[index - 1].tick : -Infinity;
  // taps never reorder lines: a tap earlier than the previous line lands just after it
  const at = Math.max(tick, prev + 1);
  return { track: moveLine(track, lines[index].id, at), next: index + 1 };
}

/** the line (and word) sounding at song time `t`, plus the next line, for a karaoke display */
export function karaokeAt(track: LyricTrack, tl: GridLike, t: number): { line?: LyricLine; next?: LyricLine; progress: number; word: number } {
  const c = tickClock(tl);
  const tick = c.toTick(t);
  let i = -1;
  for (let k = 0; k < track.lines.length; k++) if (track.lines[k].tick <= tick) i = k;
  const line = i >= 0 ? track.lines[i] : undefined;
  const next = track.lines[i + 1];
  if (!line) return { next, progress: 0, word: -1 };
  // a line stays up until the next one, but at most 4 bars
  const end = Math.min(next?.tick ?? Infinity, line.tick + 16 * LYRIC_PPQ);
  if (tick >= end) return { next, progress: 1, word: -1 };
  const progress = (tick - line.tick) / Math.max(1, end - line.tick);
  let word = -1;
  if (line.words) for (let k = 0; k < line.words.length; k++) if (line.words[k].tick <= tick) word = k;
  return { line, next, progress, word };
}

/** LRC text back out (for sharing), at the timeline's current tempo */
export function trackToLrc(track: LyricTrack, tl: GridLike): string {
  const c = tickClock(tl);
  const stamp = (s: number) => {
    const t = Math.max(0, s);
    const m = Math.floor(t / 60);
    const sec = t - m * 60;
    return `${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`;
  };
  const head = [track.meta?.title ? `[ti:${track.meta.title}]` : '', track.meta?.artist ? `[ar:${track.meta.artist}]` : ''].filter(Boolean);
  const body = track.lines.map((l) =>
    l.words ? `[${stamp(c.toSeconds(l.tick))}]` + l.words.map((w) => `<${stamp(c.toSeconds(w.tick))}>${w.text}`).join(' ') : `[${stamp(c.toSeconds(l.tick))}]${l.text}`,
  );
  return [...head, ...body].join('\n') + '\n';
}
