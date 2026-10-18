/**
 * Mastery State Machine
 * Evaluates learner progression across practice attempts.
 * Default criteria: pitch >= 95%, timing >= 90%, 3 consecutive passes, 0 missed critical notes.
 */

import type { MasteryState, PracticeAttempt } from '@keysutra/timeline-schema';

export interface MasteryCriteria {
  minPitchAccuracy: number; // default: 0.95
  minTimingAccuracy: number; // default: 0.90
  requiredConsecutivePasses: number; // default: 3
  disallowCriticalMisses: boolean; // default: true
}

export const DEFAULT_MASTERY_CRITERIA: MasteryCriteria = {
  minPitchAccuracy: 0.95,
  minTimingAccuracy: 0.9,
  requiredConsecutivePasses: 3,
  disallowCriticalMisses: true,
};

export function updateMasteryState(
  currentState: MasteryState | null,
  attempt: PracticeAttempt,
  criteria: MasteryCriteria = DEFAULT_MASTERY_CRITERIA,
): MasteryState {
  const current: MasteryState = currentState || {
    segmentIndex: attempt.segmentIndex,
    status: 'notStarted',
    consecutivePasses: 0,
    bestPitchAccuracy: 0,
    bestTimingAccuracy: 0,
    highestTempoMastered: 0,
  };

  const isPass =
    attempt.pitchAccuracy >= criteria.minPitchAccuracy &&
    attempt.timingAccuracy >= criteria.minTimingAccuracy &&
    (!criteria.disallowCriticalMisses || attempt.missedCriticalNotes === 0);

  const consecutivePasses = isPass ? current.consecutivePasses + 1 : 0;
  let status: MasteryState['status'] = current.status;

  if (consecutivePasses >= criteria.requiredConsecutivePasses) {
    status = 'mastered';
  } else if (isPass) {
    status = status === 'mastered' ? 'mastered' : 'passed';
  } else {
    status = status === 'mastered' ? 'mastered' : 'learning';
  }

  return {
    segmentIndex: attempt.segmentIndex,
    status,
    consecutivePasses,
    bestPitchAccuracy: Math.max(current.bestPitchAccuracy, attempt.pitchAccuracy),
    bestTimingAccuracy: Math.max(current.bestTimingAccuracy, attempt.timingAccuracy),
    highestTempoMastered:
      status === 'mastered'
        ? Math.max(current.highestTempoMastered, attempt.tempoScale)
        : current.highestTempoMastered,
    lastAttemptAt: attempt.timestamp,
  };
}
