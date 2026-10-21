/**
 * Metronome and count-in schedule (plan L2.5): one click per beat of the song's beat grid, so it
 * follows the tempo map (and the steady-tempo transform, which rewrites the grid), mapped through
 * the practice clock to audio-clock times. Pure, so the timing can be checked offline.
 */
import type { PracticeClock } from './practice-clock';

export interface MetronomeClick {
  /** audio-clock seconds (AudioContext.currentTime domain) */
  at: number;
  /** downbeat (accented) */
  accent: boolean;
  /** the song second the click marks */
  song: number;
}

/**
 * @param audioNow  AudioContext time at the moment `hostNow` was read
 * @param hostNow   performance.now() at the same moment
 */
export function metronomeClicks(
  beats: { t: number; beat: number }[],
  clock: PracticeClock,
  fromSong: number,
  toSong: number,
  audioNow: number,
  hostNow: number,
): MetronomeClick[] {
  const out: MetronomeClick[] = [];
  for (const b of beats) {
    if (b.t < fromSong - 1e-3 || b.t > toSong) continue;
    const at = audioNow + (clock.hostAt(b.t) - hostNow) / 1000;
    if (at > audioNow) out.push({ at, accent: b.beat === 1, song: b.t });
  }
  return out;
}
