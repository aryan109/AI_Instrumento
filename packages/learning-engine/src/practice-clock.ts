/**
 * Practice Clock
 * Synchronizes host performance time, audio context time, and song ticks under a given practice tempo scale.
 */

import type { TempoMapCore } from '@keysutra/music-core';

export class PracticeClock {
  private anchorHostTime = 0;
  private anchorSongSec = 0;
  private tempoScale = 1.0;
  private isRunning = false;
  private latencyOffsetMs = 0; // Calibration offset

  constructor(private tempoMap: TempoMapCore) {}

  setLatencyOffset(offsetMs: number) {
    this.latencyOffsetMs = offsetMs;
  }

  setTempoScale(scale: number) {
    const currentSongSec = this.getCurrentSongSec();
    this.anchorSongSec = currentSongSec;
    this.anchorHostTime = performance.now();
    this.tempoScale = Math.max(0.1, Math.min(2.0, scale));
  }

  getTempoScale(): number {
    return this.tempoScale;
  }

  start(atSongSec = 0) {
    this.anchorSongSec = atSongSec;
    this.anchorHostTime = performance.now();
    this.isRunning = true;
  }

  pause() {
    if (!this.isRunning) return;
    this.anchorSongSec = this.getCurrentSongSec();
    this.isRunning = false;
  }

  seek(songSec: number) {
    this.anchorSongSec = songSec;
    this.anchorHostTime = performance.now();
  }

  getCurrentSongSec(): number {
    if (!this.isRunning) return this.anchorSongSec;
    const elapsedHostSec = (performance.now() - this.anchorHostTime) / 1000;
    return this.anchorSongSec + elapsedHostSec * this.tempoScale;
  }

  getCurrentTick(): number {
    return this.tempoMap.secToTick(this.getCurrentSongSec());
  }

  /**
   * Convert an expected song second timestamp to expected host timestamp (in performance.now() domain)
   */
  songSecToExpectedHostTime(songSec: number): number {
    const deltaSongSec = songSec - this.anchorSongSec;
    const deltaHostMs = (deltaSongSec / this.tempoScale) * 1000;
    return this.anchorHostTime + deltaHostMs + this.latencyOffsetMs;
  }

  /**
   * Convert a host timestamp (performance.now()) to song second timestamp
   */
  hostTimeToSongSec(hostTime: number): number {
    const deltaHostSec = (hostTime - this.anchorHostTime - this.latencyOffsetMs) / 1000;
    return this.anchorSongSec + deltaHostSec * this.tempoScale;
  }
}
