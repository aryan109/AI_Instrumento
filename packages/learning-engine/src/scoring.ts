/**
 * Scoring Engine
 * Evaluates performance accuracy by matching incoming user InputEvents against expected TimedNotes.
 */

import type { TimedNote } from '@keysutra/timeline-schema';
import type { InputEvent } from './input';

export type NoteScoreKind = 'correct' | 'wrongPitch' | 'early' | 'late' | 'missed' | 'extra';

export interface NoteScoreResult {
  expectedNoteId?: string;
  pitch: number;
  kind: NoteScoreKind;
  offsetMs: number; // difference: actualHostTime - expectedHostTime (negative = early, positive = late)
  isCritical: boolean;
}

export interface AttemptScoringSummary {
  pitchAccuracy: number; // 0.0 to 1.0
  timingAccuracy: number; // 0.0 to 1.0
  correctCount: number;
  wrongPitchCount: number;
  earlyCount: number;
  lateCount: number;
  missedCount: number;
  extraCount: number;
  missedCriticalNotes: number;
  meanOffsetMs: number;
  stdevOffsetMs: number;
  passed: boolean;
  results: NoteScoreResult[];
}

export interface ScoringConfig {
  perfectWindowMs: number; // default: 80ms
  acceptWindowMs: number; // default: 180ms
  passPitchThreshold: number; // default: 0.95 (95%)
  passTimingThreshold: number; // default: 0.90 (90%)
  requireNoCriticalMisses: boolean; // default: true
}

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  perfectWindowMs: 80,
  acceptWindowMs: 180,
  passPitchThreshold: 0.95,
  passTimingThreshold: 0.9,
  requireNoCriticalMisses: true,
};

export function scoreAttempt(
  expectedNotes: { note: TimedNote; expectedHostTime: number; isCritical: boolean }[],
  inputEvents: InputEvent[],
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): AttemptScoringSummary {
  const noteOns = inputEvents.filter((e) => e.kind === 'on');
  const matchedInputIndices = new Set<number>();
  const matchedExpectedIndices = new Set<number>();
  const results: NoteScoreResult[] = [];

  const offsets: number[] = [];
  let correctCount = 0;
  let wrongPitchCount = 0;
  let earlyCount = 0;
  let lateCount = 0;
  let missedCount = 0;
  let missedCriticalNotes = 0;

  // 1. Match correct pitches within the accept window. Assignment is global, closest pair first, so an
  //    earlier expected note can never steal a press that sits closer to a later note (KI-002).
  const pairs: { eIdx: number; iIdx: number; delta: number }[] = [];
  for (let eIdx = 0; eIdx < expectedNotes.length; eIdx++) {
    const { note, expectedHostTime } = expectedNotes[eIdx];
    for (let iIdx = 0; iIdx < noteOns.length; iIdx++) {
      if (noteOns[iIdx].pitch !== note.pitch) continue;
      const delta = Math.abs(noteOns[iIdx].hostTime - expectedHostTime);
      if (delta <= config.acceptWindowMs) pairs.push({ eIdx, iIdx, delta });
    }
  }
  pairs.sort((a, b) => a.delta - b.delta || a.eIdx - b.eIdx || a.iIdx - b.iIdx);
  for (const { eIdx, iIdx: bestMatchIdx } of pairs) {
    if (matchedExpectedIndices.has(eIdx) || matchedInputIndices.has(bestMatchIdx)) continue;
    const { note, expectedHostTime, isCritical } = expectedNotes[eIdx];
    {
      matchedInputIndices.add(bestMatchIdx);
      matchedExpectedIndices.add(eIdx);
      const input = noteOns[bestMatchIdx];
      const offsetMs = input.hostTime - expectedHostTime;
      offsets.push(offsetMs);

      if (Math.abs(offsetMs) <= config.perfectWindowMs) {
        correctCount++;
        results.push({ expectedNoteId: note.noteId, pitch: note.pitch, kind: 'correct', offsetMs, isCritical });
      } else if (offsetMs < 0) {
        earlyCount++;
        results.push({ expectedNoteId: note.noteId, pitch: note.pitch, kind: 'early', offsetMs, isCritical });
      } else {
        lateCount++;
        results.push({ expectedNoteId: note.noteId, pitch: note.pitch, kind: 'late', offsetMs, isCritical });
      }
    }
  }

  // 2. Match wrong pitch at right time
  for (let eIdx = 0; eIdx < expectedNotes.length; eIdx++) {
    if (matchedExpectedIndices.has(eIdx)) continue;
    const { note, expectedHostTime, isCritical } = expectedNotes[eIdx];

    let bestMatchIdx = -1;
    let minDelta = Infinity;

    for (let iIdx = 0; iIdx < noteOns.length; iIdx++) {
      if (matchedInputIndices.has(iIdx)) continue;
      const input = noteOns[iIdx];
      const delta = Math.abs(input.hostTime - expectedHostTime);

      if (delta <= config.acceptWindowMs && delta < minDelta) {
        minDelta = delta;
        bestMatchIdx = iIdx;
      }
    }

    if (bestMatchIdx !== -1) {
      matchedInputIndices.add(bestMatchIdx);
      matchedExpectedIndices.add(eIdx);
      const input = noteOns[bestMatchIdx];
      const offsetMs = input.hostTime - expectedHostTime;
      wrongPitchCount++;
      if (isCritical) missedCriticalNotes++;
      results.push({ expectedNoteId: note.noteId, pitch: input.pitch, kind: 'wrongPitch', offsetMs, isCritical });
    } else {
      // Missed note
      missedCount++;
      if (isCritical) missedCriticalNotes++;
      results.push({ expectedNoteId: note.noteId, pitch: note.pitch, kind: 'missed', offsetMs: config.acceptWindowMs, isCritical });
    }
  }

  // 3. Any leftover input events are extra presses
  let extraCount = 0;
  for (let iIdx = 0; iIdx < noteOns.length; iIdx++) {
    if (!matchedInputIndices.has(iIdx)) {
      extraCount++;
      const input = noteOns[iIdx];
      results.push({ pitch: input.pitch, kind: 'extra', offsetMs: 0, isCritical: false });
    }
  }

  const totalExpected = Math.max(1, expectedNotes.length);
  const totalNotesPlayed = correctCount + earlyCount + lateCount + wrongPitchCount;

  const pitchAccuracy = totalNotesPlayed > 0 ? (correctCount + earlyCount + lateCount) / Math.max(totalExpected, totalNotesPlayed + extraCount) : 0;
  const timingAccuracy = (correctCount + (earlyCount + lateCount) * 0.7) / totalExpected;

  const meanOffsetMs = offsets.length > 0 ? offsets.reduce((a, b) => a + b, 0) / offsets.length : 0;
  const variance = offsets.length > 1 ? offsets.reduce((a, b) => a + Math.pow(b - meanOffsetMs, 2), 0) / (offsets.length - 1) : 0;
  const stdevOffsetMs = Math.sqrt(variance);

  const passed =
    pitchAccuracy >= config.passPitchThreshold &&
    timingAccuracy >= config.passTimingThreshold &&
    (!config.requireNoCriticalMisses || missedCriticalNotes === 0);

  return {
    pitchAccuracy: Math.max(0, Math.min(1, pitchAccuracy)),
    timingAccuracy: Math.max(0, Math.min(1, timingAccuracy)),
    correctCount,
    wrongPitchCount,
    earlyCount,
    lateCount,
    missedCount,
    extraCount,
    missedCriticalNotes,
    meanOffsetMs,
    stdevOffsetMs,
    passed,
    results,
  };
}
