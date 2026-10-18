/**
 * Bracketed (progressive cumulative) practice plans, Master Doc §4.2.
 *
 * One generator works on section *ranges* (from..to). Default pattern for sections 1-4:
 *   1 · 2 · 1–2 · 3 · 2–3 · 1–3 · 4 · 3–4 · 1–4
 * With `joinPrevious: false` the pairwise join is dropped:
 *   1 · 2 · 1–2 · 3 · 1–3 · 4 · 1–4
 * For long songs the build-up is capped at the last `window` sections, with a review from the very
 * start every `reviewEvery` new sections and a full-song run at the end.
 */
import type { ScheduleStep, Segment } from '@keysutra/timeline-schema';

export type BracketKind = 'new' | 'join' | 'build' | 'review';

export interface BracketStep {
  kind: BracketKind;
  /** inclusive section index range */
  from: number;
  to: number;
}

export interface BracketOptions {
  /** after a new section, practise it joined with the one before (k-1..k) */
  joinPrevious: boolean;
  /** build-up steps cover at most this many sections (Infinity = always from the start) */
  window: number;
  /** insert a review from section 1 every N new sections (when the window does not reach the start) */
  reviewEvery: number;
}

export const DEFAULT_BRACKET_OPTIONS: BracketOptions = { joinPrevious: true, window: 4, reviewEvery: 4 };

export function buildBracketPlan(count: number, options: Partial<BracketOptions> = {}): BracketStep[] {
  const o = { ...DEFAULT_BRACKET_OPTIONS, ...options };
  if (count <= 0) return [];
  const steps: BracketStep[] = [];
  const push = (kind: BracketKind, from: number, to: number) => {
    const last = steps[steps.length - 1];
    if (last && last.from === from && last.to === to) return; // never the same range twice in a row
    steps.push({ kind, from, to });
  };
  push('new', 0, 0);
  for (let i = 1; i < count; i++) {
    push('new', i, i);
    if (o.joinPrevious) push('join', i - 1, i);
    const from = Math.max(0, i - (Number.isFinite(o.window) ? o.window : Infinity) + 1);
    if (i - from + 1 > (o.joinPrevious ? 2 : 1)) push('build', from, i);
    const startReached = from === 0;
    if (!startReached && (i + 1) % o.reviewEvery === 0 && i < count - 1) push('review', 0, i);
  }
  if (count > 1) push('review', 0, count - 1);
  return steps;
}

export function bracketLabel(step: BracketStep): string {
  const range = step.from === step.to ? `${step.from + 1}` : `${step.from + 1}–${step.to + 1}`;
  const verb = { new: 'New', join: 'Join', build: 'Build up', review: 'Review' }[step.kind];
  return `${verb} · ${step.from === step.to ? 'Section' : 'Sections'} ${range}`;
}

// ----------------------------------------------------------------------------- canonical (v2) wrapper

export interface ScheduleConfig {
  cumulativeWindow: number; // max window of segments to join cumulatively (default: 4)
  reviewEvery: number; // insert full song review every K segments (default: 4)
}

export const DEFAULT_SCHEDULE_CONFIG: ScheduleConfig = {
  cumulativeWindow: 4,
  reviewEvery: 4,
};

/** Master Doc §4.2 schedule over canonical segments, labelled A, B, A+B, … (same generator). */
export function buildCumulativeSchedule(segments: Segment[], config: ScheduleConfig = DEFAULT_SCHEDULE_CONFIG): ScheduleStep[] {
  const letter = (i: number) => String.fromCharCode(65 + (i % 26));
  const plan = buildBracketPlan(segments.length, { joinPrevious: true, window: config.cumulativeWindow, reviewEvery: config.reviewEvery });
  return plan.map((s, n) => {
    const indices = Array.from({ length: s.to - s.from + 1 }, (_, k) => s.from + k);
    const names = indices.map(letter).join('+');
    const isFinal = n === plan.length - 1 && s.kind === 'review';
    const kind = s.kind === 'new' ? 'learn' : s.kind === 'build' ? 'cumulative' : s.kind;
    const label = s.kind === 'new' ? `Learn ${names}` : s.kind === 'join' ? `Join ${names}` : s.kind === 'build' ? `Combine ${names}` : isFinal ? `Full Song Performance (${names})` : `Review Checkpoint (${names})`;
    return {
      stepId: isFinal ? 'step-final-performance' : `step-${s.to}-${kind}${s.kind === 'review' ? '-review' : ''}`,
      kind: kind as ScheduleStep['kind'],
      segmentIndices: indices,
      targetTempo: 1.0,
      label,
    };
  });
}
