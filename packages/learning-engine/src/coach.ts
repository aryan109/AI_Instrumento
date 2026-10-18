/**
 * Sutra AI Rule-Based Coach
 * Recommends adaptive practice actions based purely on evidence from learner practice attempts.
 * Respects pedagogical constraints: objective, non-patronizing, strictly evidence-driven.
 */

import type { MasteryState, PracticeAttempt } from '@keysutra/timeline-schema';

export type CoachActionType =
  | 'increase_tempo'
  | 'decrease_tempo'
  | 'switch_to_rhythm_mode'
  | 'advance_next_step'
  | 'combine_segments'
  | 'take_break';

export interface CoachRecommendation {
  id: string;
  action: CoachActionType;
  title: string;
  reason: string;
  suggestedTempoScale?: number;
  confidence: number;
}

export function generateCoachRecommendations(
  recentAttempts: PracticeAttempt[],
  masteryState: MasteryState | null,
  currentTempoScale = 1.0,
): CoachRecommendation[] {
  if (recentAttempts.length === 0) {
    return [
      {
        id: 'rec-start',
        action: 'advance_next_step',
        title: 'Start Practice at Comfortable Pace',
        reason: 'Begin by playing through the passage at 60% tempo to learn the hand positions.',
        suggestedTempoScale: 0.6,
        confidence: 0.9,
      },
    ];
  }

  const latest = recentAttempts[recentAttempts.length - 1];
  const recommendations: CoachRecommendation[] = [];

  // Rule 1: High pitch accuracy, but struggling with timing -> Recommend rhythm mode
  if (latest.pitchAccuracy >= 0.9 && latest.timingAccuracy < 0.75) {
    recommendations.push({
      id: `rec-rhythm-${latest.id}`,
      action: 'switch_to_rhythm_mode',
      title: 'Practice with Rhythm Mode',
      reason: `Pitch accuracy is strong (${Math.round(latest.pitchAccuracy * 100)}%), but timing is lagging (${Math.round(latest.timingAccuracy * 100)}%). Rhythm mode helps lock into the groove without pitch worry.`,
      confidence: 0.95,
    });
  }

  // Rule 2: Repeated failure (2+ consecutive fails) -> Suggest lowering tempo by 10%
  const lastTwo = recentAttempts.slice(-2);
  const consecutiveFails = lastTwo.length === 2 && lastTwo.every((a) => !a.passed);
  if (consecutiveFails) {
    const newTempo = Math.max(0.4, Number((currentTempoScale - 0.1).toFixed(2)));
    recommendations.push({
      id: `rec-tempo-down-${latest.id}`,
      action: 'decrease_tempo',
      title: 'Slow Down for Clarity',
      reason: `Recent attempts fell below passing threshold. Slowing down to ${Math.round(newTempo * 100)}% BPM gives your hands time to form muscle memory.`,
      suggestedTempoScale: newTempo,
      confidence: 0.88,
    });
  }

  // Rule 3: Segment Mastered! -> Advance or increase tempo
  if (masteryState?.status === 'mastered') {
    if (currentTempoScale < 1.0) {
      const newTempo = Math.min(1.0, Number((currentTempoScale + 0.05).toFixed(2)));
      recommendations.push({
        id: `rec-tempo-up-${latest.id}`,
        action: 'increase_tempo',
        title: 'Speed Up toward Target BPM',
        reason: `You have mastered this segment at ${Math.round(currentTempoScale * 100)}% BPM! Step up to ${Math.round(newTempo * 100)}% to build fluency.`,
        suggestedTempoScale: newTempo,
        confidence: 0.92,
      });
    } else {
      recommendations.push({
        id: `rec-advance-${latest.id}`,
        action: 'advance_next_step',
        title: 'Advance to Next Practice Step',
        reason: 'Segment is fully mastered at full tempo. Ready to learn the next passage or join adjacent segments.',
        confidence: 0.95,
      });
    }
  }

  // Default fallback if no specific rule fired
  if (recommendations.length === 0) {
    if (latest.passed) {
      recommendations.push({
        id: `rec-repeat-${latest.id}`,
        action: 'advance_next_step',
        title: 'Reinforce Mastery',
        reason: `Great pass! Repeat once more to solidify consecutive streak (${masteryState?.consecutivePasses || 1}/3).`,
        confidence: 0.8,
      });
    } else {
      recommendations.push({
        id: `rec-retry-${latest.id}`,
        action: 'advance_next_step',
        title: 'Retry Passage',
        reason: 'Focus on hitting the downbeats on time.',
        confidence: 0.75,
      });
    }
  }

  return recommendations;
}
