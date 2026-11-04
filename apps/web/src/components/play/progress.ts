/**
 * What a learner has done with each song, kept on the device so it survives closing the app,
 * restarting the tablet and installing a new app version over the old one:
 *   - where they stopped (section, Learn or Practise, speed, time in the video), to continue there;
 *   - each section's best Practise score, for "62% learned".
 * Sections are stored by their key (not their number), so a song whose sections change in a later
 * version keeps what still matches.
 */

/** a section counts as learned once Practise is finished with at least this share right */
export const LEARNED_AT = 0.8;

export interface SectionRecord {
  /** best share of right presses in a finished Practise run, 0–1 */
  best: number;
  /** when it was last practised (ms since 1970) */
  at: number;
}

export interface SongProgress {
  /** where to continue */
  place: { section: string; mode: 'learn' | 'practise'; rate: number; time: number } | null;
  sections: Record<string, SectionRecord>;
  /** learnedShare at the last save, for the song list (which does not load the song) */
  share?: number;
  updated: number;
}

export const EMPTY: SongProgress = { place: null, sections: {}, updated: 0 };

/** share of the song's notes in learned sections, 0–1 (long sections count for more) */
export function learnedShare(sections: { key: string; noteCount: number }[], p: SongProgress): number {
  const total = sections.reduce((n, s) => n + s.noteCount, 0);
  if (!total) return 0;
  const done = sections.reduce((n, s) => n + ((p.sections[s.key]?.best ?? 0) >= LEARNED_AT ? s.noteCount : 0), 0);
  return done / total;
}

export const isLearned = (p: SongProgress, key: string) => (p.sections[key]?.best ?? 0) >= LEARNED_AT;

/** a finished Practise run: keeps the best score */
export function withScore(p: SongProgress, key: string, score: number, now = Date.now()): SongProgress {
  const old = p.sections[key];
  return { ...p, sections: { ...p.sections, [key]: { best: Math.max(old?.best ?? 0, score), at: now } }, updated: now };
}

export function withPlace(p: SongProgress, place: NonNullable<SongProgress['place']>, now = Date.now()): SongProgress {
  return { ...p, place, updated: now };
}

// -------------------------------------------------------------------------------------- storage

const KEY = (songId: string) => `keysutra.progress.${songId}`;

export function loadProgress(songId: string): SongProgress {
  try {
    const j = JSON.parse(localStorage.getItem(KEY(songId)) ?? 'null') as SongProgress | null;
    return j && typeof j === 'object' && j.sections ? { ...EMPTY, ...j } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function saveProgress(songId: string, p: SongProgress) {
  try {
    localStorage.setItem(KEY(songId), JSON.stringify(p));
  } catch {
    /* storage full or blocked: progress is a convenience, playing goes on */
  }
}

export function resetProgress(songId: string) {
  try {
    localStorage.removeItem(KEY(songId));
  } catch {}
}

/** ask the browser not to clear this app's storage when the device runs low on space */
export function keepStorage() {
  try {
    void navigator.storage?.persist?.();
  } catch {}
}
