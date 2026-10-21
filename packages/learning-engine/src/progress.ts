/**
 * Progress over the attempts the Learn page saves (Master Doc §4.4–4.6, plan L3.4, L3.5, L3.9).
 *
 * Pure functions over plain attempt records, so they work the same for one section, a bracketed
 * range or a whole song, and are easy to test with synthetic histories:
 *   - stageFor            notStarted → learning → passed → mastered (never blocking)
 *   - tempoSuggestion     +5% after passes at the current tempo, −10% after repeated failures
 *   - criticalNoteIds     phrase-final notes, notes on beat 1, and notes a beat or longer
 *   - recommend           the next practice step, each with the evidence behind it
 * All thresholds are hypotheses for the beginner study (L3.10) and are configurable.
 */
import type { Timeline, TimelineNote } from '@keysutra/timeline-schema';

export type AttemptMode = 'learn' | 'practise' | 'test' | 'rhythm';

/** the fields of a saved result this module reads (structurally matches storage's LearnResult) */
export interface AttemptLike {
  mode: AttemptMode;
  /** "followMe" tests waited for the learner: shown, but not counted for mastery or tempo */
  variant?: string;
  tempo: number;
  at: number;
  accuracy?: number;
  timing?: number;
  missed?: number;
  /** test: expected critical notes that were missed */
  criticalMissed?: number;
  /** test: ids of the notes that were missed */
  missedIds?: number[];
  groupsTotal?: number;
  cleanGroups?: number;
}

export type Stage = 'notStarted' | 'learning' | 'passed' | 'mastered';

export interface MasteryRules {
  /** right notes share (wrong presses count against it) */
  minAccuracy: number;
  /** share of right notes that were on time */
  minTiming: number;
  /** consecutive passing tests to master */
  passesToMaster: number;
  /** missed critical notes allowed in a passing test */
  criticalMissesAllowed: number;
}

export const DEFAULT_MASTERY_RULES: MasteryRules = { minAccuracy: 0.95, minTiming: 0.9, passesToMaster: 3, criticalMissesAllowed: 0 };

export interface Progress {
  stage: Stage;
  /** passing tests in a row, counting back from the latest test */
  streak: number;
  tests: number;
  bestAccuracy: number;
  bestTiming: number;
  /** highest tempo a passing test was played at (0 = none) */
  bestPassTempo: number;
  /** what the latest test still lacks, e.g. timing 84% of 90% */
  gap: { accuracy?: [number, number]; timing?: [number, number]; criticalMissed?: number } | null;
}

export function isPassingTest(a: AttemptLike, rules: MasteryRules = DEFAULT_MASTERY_RULES): boolean {
  return (
    a.mode === 'test' &&
    !a.variant &&
    (a.accuracy ?? 0) >= rules.minAccuracy &&
    (a.timing ?? 0) >= rules.minTiming &&
    (a.criticalMissed ?? 0) <= rules.criticalMissesAllowed
  );
}

/** attempts of one practice unit, any order */
export function stageFor(attempts: AttemptLike[], rules: MasteryRules = DEFAULT_MASTERY_RULES): Progress {
  const sorted = [...attempts].sort((a, b) => a.at - b.at);
  const tests = sorted.filter((a) => a.mode === 'test' && !a.variant);
  let streak = 0;
  let mastered = false;
  let anyPass = false;
  let bestPassTempo = 0;
  for (const t of tests) {
    if (isPassingTest(t, rules)) {
      streak += 1;
      anyPass = true;
      bestPassTempo = Math.max(bestPassTempo, t.tempo);
      // once mastered, a later slip does not take it away (it queues a review instead)
      if (streak >= rules.passesToMaster) mastered = true;
    } else streak = 0;
  }
  const last = tests[tests.length - 1];
  let gap: Progress['gap'] = null;
  if (last && !isPassingTest(last, rules)) {
    gap = {};
    if ((last.accuracy ?? 0) < rules.minAccuracy) gap.accuracy = [last.accuracy ?? 0, rules.minAccuracy];
    if ((last.timing ?? 0) < rules.minTiming) gap.timing = [last.timing ?? 0, rules.minTiming];
    if ((last.criticalMissed ?? 0) > rules.criticalMissesAllowed) gap.criticalMissed = last.criticalMissed;
  }
  const stage: Stage = mastered ? 'mastered' : anyPass ? 'passed' : sorted.length ? 'learning' : 'notStarted';
  return {
    stage,
    streak,
    tests: tests.length,
    bestAccuracy: Math.max(0, ...tests.map((t) => t.accuracy ?? 0)),
    bestTiming: Math.max(0, ...tests.map((t) => t.timing ?? 0)),
    bestPassTempo,
    gap,
  };
}

// ------------------------------------------------------------------------------------ tempo

export interface TempoRules {
  /** passing tests in a row at the current tempo before suggesting faster */
  passesToSpeedUp: number;
  /** failing tests in a row at the current tempo before suggesting slower */
  failsToSlowDown: number;
  stepUp: number;
  stepDown: number;
  min: number;
  /** the learner's target (1 = the song's tempo) */
  target: number;
}

export const DEFAULT_TEMPO_RULES: TempoRules = { passesToSpeedUp: 2, failsToSlowDown: 2, stepUp: 0.05, stepDown: 0.1, min: 0.4, target: 1 };

export interface TempoSuggestion {
  direction: 'up' | 'down';
  to: number;
  reason: string;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const roundTempo = (x: number) => Math.round(x * 100) / 100;

/**
 * Looks only at completed tests at the current tempo, so a suggestion can only change at an attempt
 * boundary. Never forced: the page offers it and logs whether it was taken.
 */
export function tempoSuggestion(
  attempts: AttemptLike[],
  currentTempo: number,
  rules: TempoRules = DEFAULT_TEMPO_RULES,
  mastery: MasteryRules = DEFAULT_MASTERY_RULES,
): TempoSuggestion | null {
  const atTempo = attempts.filter((a) => a.mode === 'test' && !a.variant && Math.abs(a.tempo - currentTempo) < 0.005).sort((a, b) => a.at - b.at);
  const tail = (n: number) => atTempo.slice(-n);
  const up = tail(rules.passesToSpeedUp);
  if (up.length === rules.passesToSpeedUp && up.every((a) => isPassingTest(a, mastery)) && currentTempo < rules.target - 1e-6) {
    const to = roundTempo(Math.min(rules.target, currentTempo + rules.stepUp));
    return { direction: 'up', to, reason: `${up.length} passing tests in a row at ${pct(currentTempo)}. Try ${pct(to)}.` };
  }
  const down = tail(rules.failsToSlowDown);
  if (down.length === rules.failsToSlowDown && down.every((a) => !isPassingTest(a, mastery)) && currentTempo > rules.min + 1e-6) {
    const to = roundTempo(Math.max(rules.min, currentTempo - rules.stepDown));
    return { direction: 'down', to, reason: `The last ${down.length} tests at ${pct(currentTempo)} did not pass. Slowing to ${pct(to)} gives your hands time.` };
  }
  return null;
}

/**
 * A comfortable first tempo from note density (plan L2.4 hypothesis): 60% below 2 notes/s,
 * 50% for 2–4 notes/s, 40% above, never below 40 BPM.
 */
export function suggestedStartTempo(notes: TimelineNote[], bpm: number): number {
  if (notes.length < 2) return 0.6;
  const span = Math.max(0.5, Math.max(...notes.map((n) => n.start)) - Math.min(...notes.map((n) => n.start)));
  const density = (notes.length - 1) / span;
  const scale = density < 2 ? 0.6 : density <= 4 ? 0.5 : 0.4;
  return roundTempo(Math.max(scale, 40 / (bpm || 120)));
}

// ------------------------------------------------------------------------------------ critical notes

/** phrase-final notes, notes on a downbeat, and notes at least one beat long (plan L3.4 hypothesis) */
export function criticalNoteIds(timeline: Timeline, notes: TimelineNote[] = timeline.notes): Set<number> {
  const beatSec = 60 / (timeline.meta.bpm || 120);
  const downbeats = timeline.beats.filter((b) => b.beat === 1).map((b) => b.t);
  const out = new Set<number>();
  const lastOfPhrase = new Map<number, TimelineNote>();
  for (const n of timeline.notes) {
    const cur = lastOfPhrase.get(n.phraseId);
    if (!cur || n.start > cur.start) lastOfPhrase.set(n.phraseId, n);
  }
  const finals = new Set([...lastOfPhrase.values()].map((n) => n.id));
  const tol = 0.08 * beatSec;
  for (const n of notes) {
    if (finals.has(n.id)) out.add(n.id);
    else if (n.end - n.start >= beatSec * 0.98) out.add(n.id);
    else if (nearest(downbeats, n.start) <= tol) out.add(n.id);
  }
  return out;
}

function nearest(sorted: number[], t: number): number {
  let lo = 0;
  let hi = sorted.length - 1;
  if (hi < 0) return Infinity;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return Math.min(Math.abs(sorted[lo] - t), lo > 0 ? Math.abs(sorted[lo - 1] - t) : Infinity);
}

// ------------------------------------------------------------------------------------ recommendations

export type RecommendationAction =
  | { kind: 'mode'; mode: AttemptMode }
  | { kind: 'tempo'; to: number }
  | { kind: 'next' }
  | { kind: 'smaller' }
  | { kind: 'review' }
  // Sutra coach (P5.4)
  | { kind: 'split' }
  | { kind: 'previous' }
  | { kind: 'combine' }
  | { kind: 'break' };

export interface Recommendation {
  id: string;
  title: string;
  /** the evidence, in plain words */
  reason: string;
  action: RecommendationAction;
}

export interface RecommendContext {
  /** attempts for the unit being practised */
  attempts: AttemptLike[];
  tempo: number;
  /** there is a next section or bracketed step */
  hasNext: boolean;
  /** the section size can still go smaller */
  canShrink: boolean;
  mastery?: MasteryRules;
  tempoRules?: TempoRules;
}

/**
 * The next practice step (plan L3.9). Ordered most useful first; the page shows the first and lets
 * the learner pick another or ignore them all. Every recommendation carries its reason.
 */
export function recommend(ctx: RecommendContext): Recommendation[] {
  const mastery = ctx.mastery ?? DEFAULT_MASTERY_RULES;
  const sorted = [...ctx.attempts].sort((a, b) => a.at - b.at);
  const out: Recommendation[] = [];
  const has = (m: AttemptMode) => sorted.some((a) => a.mode === m);
  const progress = stageFor(sorted, mastery);
  const tests = sorted.filter((a) => a.mode === 'test' && !a.variant);
  const lastTest = tests[tests.length - 1];

  if (!sorted.length) {
    out.push({ id: 'watch', title: 'Watch it first', reason: 'No attempts yet. Learn mode shows which keys to press, in order, at a slow tempo.', action: { kind: 'mode', mode: 'learn' } });
    return out;
  }

  if (progress.stage === 'mastered') {
    const s = tempoSuggestion(sorted, ctx.tempo, ctx.tempoRules, mastery);
    if (s?.direction === 'up') out.push({ id: 'faster', title: `Speed up to ${pct(s.to)}`, reason: `Mastered at ${pct(progress.bestPassTempo)}. ${s.reason}`, action: { kind: 'tempo', to: s.to } });
    if (ctx.hasNext) out.push({ id: 'next', title: 'Move on to the next step', reason: `Mastered: ${progress.streak} passing tests in a row.`, action: { kind: 'next' } });
    if (lastTest && !isPassingTest(lastTest, mastery)) out.push({ id: 'review', title: 'Review this once more', reason: 'Mastered earlier, but the latest test slipped.', action: { kind: 'review' } });
    if (!out.length) out.push({ id: 'done', title: 'Mastered', reason: 'This part is mastered at full tempo. Try the whole song.', action: { kind: 'next' } });
    return out;
  }

  if (!has('practise') && !has('test')) {
    out.push({ id: 'practise', title: 'Now play it yourself', reason: 'You have watched it. Practise mode waits for each key, so there is no rush.', action: { kind: 'mode', mode: 'practise' } });
    return out;
  }

  const practices = sorted.filter((a) => a.mode === 'practise');
  const lastPractise = practices[practices.length - 1];
  if (!lastTest) {
    const clean = lastPractise && lastPractise.groupsTotal ? (lastPractise.cleanGroups ?? 0) / lastPractise.groupsTotal : 0;
    if (clean >= 0.8) out.push({ id: 'test', title: 'Ready for a test', reason: `${pct(clean)} of notes right first try in practise. Test plays in time, without guide lights.`, action: { kind: 'mode', mode: 'test' } });
    else out.push({ id: 'practise-more', title: 'Practise once more', reason: `${pct(clean)} of notes right first try; aim for 80% before testing.`, action: { kind: 'mode', mode: 'practise' } });
    return out;
  }

  // notes missed again and again → the unit is too long or too fast
  const recent = tests.slice(-3);
  const misses = new Map<number, number>();
  for (const t of recent) for (const id of t.missedIds ?? []) misses.set(id, (misses.get(id) ?? 0) + 1);
  const repeated = [...misses.values()].filter((n) => n >= 2).length;

  if ((lastTest.accuracy ?? 0) >= 0.9 && (lastTest.timing ?? 0) < 0.75) {
    out.push({
      id: 'rhythm',
      title: 'Work on the rhythm',
      reason: `The keys are right (${pct(lastTest.accuracy ?? 0)}), but only ${pct(lastTest.timing ?? 0)} were on time. Rhythm mode drills timing alone; any key counts.`,
      action: { kind: 'mode', mode: 'rhythm' },
    });
  }
  if (repeated >= 2 && recent.length >= 2) {
    if (ctx.canShrink) out.push({ id: 'smaller', title: 'Use smaller sections', reason: `${repeated} notes were missed in more than one of your last tests. Shorter sections help.`, action: { kind: 'smaller' } });
    const to = roundTempo(Math.max((ctx.tempoRules ?? DEFAULT_TEMPO_RULES).min, ctx.tempo - 0.1));
    if (to < ctx.tempo) out.push({ id: 'slower-misses', title: `Slow down to ${pct(to)}`, reason: `${repeated} notes keep being missed at ${pct(ctx.tempo)}.`, action: { kind: 'tempo', to } });
  }
  const s = tempoSuggestion(sorted, ctx.tempo, ctx.tempoRules, mastery);
  if (s && !out.some((r) => r.action.kind === 'tempo')) out.push({ id: `tempo-${s.direction}`, title: s.direction === 'up' ? `Speed up to ${pct(s.to)}` : `Slow down to ${pct(s.to)}`, reason: s.reason, action: { kind: 'tempo', to: s.to } });

  if (progress.stage === 'passed') {
    out.push({ id: 'again', title: `Test again (${progress.streak} of ${mastery.passesToMaster})`, reason: `Passed. ${mastery.passesToMaster} passing tests in a row master it.`, action: { kind: 'mode', mode: 'test' } });
    if (ctx.hasNext) out.push({ id: 'skip', title: 'Or move on now', reason: 'You can always move on; this part stays in your review list.', action: { kind: 'next' } });
  } else if (progress.gap) {
    const parts: string[] = [];
    if (progress.gap.accuracy) parts.push(`right notes ${pct(progress.gap.accuracy[0])} of ${pct(progress.gap.accuracy[1])}`);
    if (progress.gap.timing) parts.push(`on time ${pct(progress.gap.timing[0])} of ${pct(progress.gap.timing[1])}`);
    if (progress.gap.criticalMissed) parts.push(`${progress.gap.criticalMissed} key note${progress.gap.criticalMissed > 1 ? 's' : ''} missed`);
    out.push({ id: 'retry', title: 'Try the test again', reason: `Not passed yet: ${parts.join(', ')}.`, action: { kind: 'mode', mode: 'test' } });
    if ((lastTest.accuracy ?? 0) < 0.8) out.push({ id: 'back-to-practise', title: 'Go back to Practise', reason: `Only ${pct(lastTest.accuracy ?? 0)} of notes were right; practise waits for each key.`, action: { kind: 'mode', mode: 'practise' } });
    if (ctx.hasNext) out.push({ id: 'skip', title: 'Or move on', reason: 'Never blocked: you can come back to this part later.', action: { kind: 'next' } });
  }
  return out;
}
