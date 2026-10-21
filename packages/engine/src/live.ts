/**
 * Live Performance mode support (plan P4.4): a song-less stage timeline, and the adaptive-quality
 * controller that keeps the frame inside its budget.
 */
import { TIMELINE_VERSION, type Timeline } from '@keysutra/timeline-schema';

/** live sessions are clocked from page load; six hours is far more than any session needs */
export const LIVE_SPAN_SEC = 6 * 3600;

/**
 * an empty "stage": no notes, a fixed camera on the keyboard range, no title card, and no fade
 * for LIVE_SPAN_SEC (finite, because the cinematic director plans its shots across the span)
 */
export function liveStageTimeline(pitchLo = 36, pitchHi = 96, title = 'Live'): Timeline {
  const center = (pitchLo + pitchHi) / 2;
  const span = Math.max(24, pitchHi - pitchLo + 4);
  return {
    version: TIMELINE_VERSION,
    meta: {
      title,
      sourceFile: '',
      durationSec: LIVE_SPAN_SEC,
      trimStart: -1,
      trimEnd: LIVE_SPAN_SEC + 2,
      firstNote: 0,
      lastNote: LIVE_SPAN_SEC,
      bpm: 120,
      timeSig: [4, 4],
      key: null,
      keyTonicPc: null,
      pitchMin: pitchLo,
      pitchMax: pitchHi,
      noteCount: 0,
      selection: 'all',
    },
    parts: [],
    notes: [],
    beats: [],
    phrases: [],
    dynamics: { t0: 0, dt: 1, values: [0.55] },
    camera: [{ t: 0, center, span }],
    cues: [],
    seed: 1,
  };
}

export interface QualityLevel {
  name: 'high' | 'medium' | 'low';
  /** render resolution scale (pixel ratio multiplier) */
  scale: number;
  /** aura / particle amount */
  aura: number;
}

export const QUALITY_LEVELS: QualityLevel[] = [
  { name: 'high', scale: 1, aura: 0.7 },
  { name: 'medium', scale: 0.75, aura: 0.45 },
  { name: 'low', scale: 0.5, aura: 0.25 },
];

/**
 * Drop one level when the frame time stays above the budget for `downAfterSec`; climb back one
 * level after `upAfterSec` comfortably under it (60 % of the budget). Hysteresis avoids flicker.
 */
export class AdaptiveQuality {
  level = 0;
  private overSince: number | null = null;
  private underSince: number | null = null;
  private smoothed = 0;

  constructor(
    readonly budgetMs = 1000 / 60,
    readonly downAfterSec = 2,
    readonly upAfterSec = 6,
  ) {}

  get current(): QualityLevel {
    return QUALITY_LEVELS[this.level];
  }

  /** feed one frame: wall-clock seconds now and how long the frame took; returns true on a change */
  sample(nowSec: number, frameMs: number): boolean {
    this.smoothed = this.smoothed ? this.smoothed * 0.9 + frameMs * 0.1 : frameMs;
    const over = this.smoothed > this.budgetMs;
    const under = this.smoothed < this.budgetMs * 0.6;
    this.overSince = over ? (this.overSince ?? nowSec) : null;
    this.underSince = under ? (this.underSince ?? nowSec) : null;
    if (this.overSince !== null && nowSec - this.overSince >= this.downAfterSec && this.level < QUALITY_LEVELS.length - 1) {
      this.level += 1;
      this.overSince = null;
      return true;
    }
    if (this.underSince !== null && nowSec - this.underSince >= this.upAfterSec && this.level > 0) {
      this.level -= 1;
      this.underSince = null;
      return true;
    }
    return false;
  }
}
