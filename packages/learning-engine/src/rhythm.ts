/**
 * Rhythm-Only Practice Mode
 * Evaluates timing precision independently of pitch.
 * Chords and rapid presses within 30ms collapse into unified rhythmic targets and hits.
 */

import type { InputEvent } from './input';

export interface RhythmTarget {
  id: string;
  expectedHostTime: number;
}

export interface RhythmScoreResult {
  hitCount: number;
  earlyCount: number;
  lateCount: number;
  missedCount: number;
  extraCount: number;
  timingAccuracy: number;
  meanOffsetMs: number;
  passed: boolean;
}

export function scoreRhythmAttempt(
  targets: RhythmTarget[],
  inputs: InputEvent[],
  windowMs = 120,
): RhythmScoreResult {
  // 1. Cluster inputs closer than 30ms into a single tap
  const rawNoteOns = inputs.filter((e) => e.kind === 'on').sort((a, b) => a.hostTime - b.hostTime);
  const clusteredTaps: { hostTime: number }[] = [];

  for (const ev of rawNoteOns) {
    if (clusteredTaps.length === 0) {
      clusteredTaps.push({ hostTime: ev.hostTime });
    } else {
      const last = clusteredTaps[clusteredTaps.length - 1];
      if (ev.hostTime - last.hostTime > 30) {
        clusteredTaps.push({ hostTime: ev.hostTime });
      }
    }
  }

  const matchedTapIndices = new Set<number>();
  const offsets: number[] = [];
  let hitCount = 0;
  let earlyCount = 0;
  let lateCount = 0;
  let missedCount = 0;

  for (const target of targets) {
    let bestTapIdx = -1;
    let minDelta = Infinity;

    for (let i = 0; i < clusteredTaps.length; i++) {
      if (matchedTapIndices.has(i)) continue;
      const tap = clusteredTaps[i];
      const delta = Math.abs(tap.hostTime - target.expectedHostTime);
      if (delta <= windowMs && delta < minDelta) {
        minDelta = delta;
        bestTapIdx = i;
      }
    }

    if (bestTapIdx !== -1) {
      matchedTapIndices.add(bestTapIdx);
      const tap = clusteredTaps[bestTapIdx];
      const offset = tap.hostTime - target.expectedHostTime;
      offsets.push(offset);

      if (Math.abs(offset) <= windowMs * 0.45) {
        hitCount++;
      } else if (offset < 0) {
        earlyCount++;
      } else {
        lateCount++;
      }
    } else {
      missedCount++;
    }
  }

  const extraCount = clusteredTaps.length - matchedTapIndices.size;
  const totalTargets = Math.max(1, targets.length);
  const timingAccuracy = (hitCount + (earlyCount + lateCount) * 0.7) / totalTargets;
  const meanOffsetMs = offsets.length > 0 ? offsets.reduce((a, b) => a + b, 0) / offsets.length : 0;
  const passed = timingAccuracy >= 0.85;

  return {
    hitCount,
    earlyCount,
    lateCount,
    missedCount,
    extraCount,
    timingAccuracy: Math.max(0, Math.min(1, timingAccuracy)),
    meanOffsetMs,
    passed,
  };
}
