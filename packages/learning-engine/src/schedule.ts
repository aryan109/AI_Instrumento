/**
 * Progressive Cumulative Schedule Generator
 * Produces the exact pedagogy schedule required by Master Doc §4.2:
 * A, B, A+B, C, B+C, A+B+C, D, C+D, A+B+C+D, ...
 */

import type { ScheduleStep, Segment } from '@keysutra/timeline-schema';

export interface ScheduleConfig {
  cumulativeWindow: number; // max window of segments to join cumulatively (default: 4)
  reviewEvery: number; // insert full song review every K segments (default: 4)
}

export const DEFAULT_SCHEDULE_CONFIG: ScheduleConfig = {
  cumulativeWindow: 4,
  reviewEvery: 4,
};

export function buildCumulativeSchedule(
  segments: Segment[],
  config: ScheduleConfig = DEFAULT_SCHEDULE_CONFIG,
): ScheduleStep[] {
  if (segments.length === 0) return [];
  const steps: ScheduleStep[] = [];

  const getLabel = (indices: number[]) =>
    indices.map((i) => String.fromCharCode(65 + (i % 26))).join('+');

  // Step 1: Learn Segment A (index 0)
  steps.push({
    stepId: 'step-0-learn',
    kind: 'learn',
    segmentIndices: [0],
    targetTempo: 1.0,
    label: `Learn ${getLabel([0])}`,
  });

  for (let i = 1; i < segments.length; i++) {
    // 1. Learn segment i individually
    steps.push({
      stepId: `step-${i}-learn`,
      kind: 'learn',
      segmentIndices: [i],
      targetTempo: 1.0,
      label: `Learn ${getLabel([i])}`,
    });

    // 2. Practice join with immediately preceding segment: (i-1) + i
    steps.push({
      stepId: `step-${i}-join`,
      kind: 'join',
      segmentIndices: [i - 1, i],
      targetTempo: 1.0,
      label: `Join ${getLabel([i - 1, i])}`,
    });

    // 3. Practice cumulative passage up to window W
    const windowStart = Math.max(0, i - config.cumulativeWindow + 1);
    const cumulativeIndices: number[] = [];
    for (let c = windowStart; c <= i; c++) cumulativeIndices.push(c);

    // If cumulative range is larger than the 2-segment join, add cumulative step
    if (cumulativeIndices.length > 2) {
      steps.push({
        stepId: `step-${i}-cumul`,
        kind: 'cumulative',
        segmentIndices: cumulativeIndices,
        targetTempo: 1.0,
        label: `Combine ${getLabel(cumulativeIndices)}`,
      });
    }

    // 4. Review checkpoint if i is a multiple of reviewEvery
    if ((i + 1) % config.reviewEvery === 0 && i < segments.length - 1) {
      const fullRange: number[] = [];
      for (let r = 0; r <= i; r++) fullRange.push(r);
      steps.push({
        stepId: `step-${i}-review`,
        kind: 'review',
        segmentIndices: fullRange,
        targetTempo: 1.0,
        label: `Review Checkpoint (${getLabel(fullRange)})`,
      });
    }
  }

  // Final full-song review
  if (segments.length > 1) {
    const allIndices = segments.map((s) => s.index);
    steps.push({
      stepId: 'step-final-performance',
      kind: 'review',
      segmentIndices: allIndices,
      targetTempo: 1.0,
      label: `Full Song Performance (${getLabel(allIndices)})`,
    });
  }

  return steps;
}
