/**
 * Sutra coach (plan P5.4): a declarative, evidence-first practice coach.
 *
 *   attempts ──gatherEvidence──▶ CoachEvidence ──COACH_RULES──▶ suggestions (+ encouragement)
 *
 * Every suggestion carries its explanation, a confidence and the exact evidence it used, and is
 * only ever a suggestion: the learner can accept or dismiss it (both are logged by the app).
 * The coach describes what happened in the playing; it never guesses how the learner feels
 * (see BANNED_PHRASES, enforced by tests).
 */
import {
  DEFAULT_MASTERY_RULES,
  DEFAULT_TEMPO_RULES,
  isPassingTest,
  recommend,
  stageFor,
  type AttemptLike,
  type MasteryRules,
  type Recommendation,
  type RecommendationAction,
  type Stage,
  type TempoRules,
} from './progress';

export interface CoachAttempt extends AttemptLike {
  /** practice-unit identity (the saved result's rangeKey) */
  unit: string;
  durationSec?: number;
  /** test / rhythm: real-time offsets of matched presses, ms, negative = early */
  offsetsMs?: number[];
}

export interface CoachContext {
  unit: { key: string; name: string };
  /** the unit just before this one, if any */
  previous?: { key: string; name: string };
  /** every attempt on the song (any unit), any order */
  attempts: CoachAttempt[];
  tempo: number;
  now: number;
  hasNext: boolean;
  canShrink: boolean;
  /** the current unit has enough notes to split in two */
  canSplit: boolean;
  mastery?: MasteryRules;
  tempoRules?: TempoRules;
}

export interface EvidenceItem {
  label: string;
  value: string;
}

interface TestSummary {
  accuracy: number;
  timing: number;
  tempo: number;
  at: number;
  passed: boolean;
}

export interface CoachEvidence {
  unit: {
    attempts: number;
    tests: number;
    practises: number;
    stage: Stage;
    streak: number;
    firstTest?: TestSummary;
    lastTest?: TestSummary;
    /** tests in a row, newest first, that did / did not pass */
    consecutivePasses: number;
    consecutiveFails: number;
    /** median signed offset of the last tests' presses (ms; negative = early), when there are enough */
    timingBiasMs: number | null;
    firstTimingBiasMs: number | null;
    /** note ids missed in at least two of the last three tests */
    repeatMissed: number[];
    /** notes repeatedly missed before the last test that the last test got right */
    fixedRepeatMisses: number[];
    /** accuracy by tempo tried (tests only) */
    tempoAccuracy: { tempo: number; accuracy: number; tests: number }[];
    bestPassTempo: number;
    firstPassTempo: number;
  };
  previous?: { name: string; stage: Stage; daysSince: number | null; lastTestPassed: boolean | null };
  session: {
    minutes: number;
    attempts: number;
    tests: number;
    /** mean test accuracy of the first / last three tests of this session (any unit) */
    earlyAccuracy: number | null;
    lateAccuracy: number | null;
  };
}

/** a session ends after this long without an attempt */
export const SESSION_GAP_MIN = 15;
const MIN_OFFSETS = 8;

const pct = (x: number) => `${Math.round(x * 100)}%`;
const ms = (x: number) => `${Math.round(Math.abs(x))} ms ${x < 0 ? 'early' : 'late'}`;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const round2 = (x: number) => Math.round(x * 100) / 100;

const realTests = (xs: CoachAttempt[]) => xs.filter((a) => a.mode === 'test' && !a.variant);

function summarize(a: CoachAttempt, rules: MasteryRules): TestSummary {
  return { accuracy: a.accuracy ?? 0, timing: a.timing ?? 0, tempo: a.tempo, at: a.at, passed: isPassingTest(a, rules) };
}

function bias(tests: CoachAttempt[]): number | null {
  const offs = tests.flatMap((t) => t.offsetsMs ?? []);
  return offs.length >= MIN_OFFSETS ? median(offs) : null;
}

export function gatherEvidence(ctx: CoachContext): CoachEvidence {
  const rules = ctx.mastery ?? DEFAULT_MASTERY_RULES;
  const all = [...ctx.attempts].sort((a, b) => a.at - b.at);
  const mine = all.filter((a) => a.unit === ctx.unit.key);
  const tests = realTests(mine);
  const progress = stageFor(mine, rules);

  let consecutivePasses = 0;
  let consecutiveFails = 0;
  for (let i = tests.length - 1; i >= 0; i--) {
    const p = isPassingTest(tests[i], rules);
    if (p && !consecutiveFails) consecutivePasses++;
    else if (!p && !consecutivePasses) consecutiveFails++;
    else break;
  }

  const count = (ts: CoachAttempt[]) => {
    const m = new Map<number, number>();
    for (const t of ts) for (const id of new Set(t.missedIds ?? [])) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  };
  const recent = tests.slice(-3);
  const repeatMissed = [...count(recent)].filter(([, n]) => n >= 2).map(([id]) => id).sort((a, b) => a - b);
  const before = tests.slice(-4, -1);
  const last = tests[tests.length - 1];
  const fixedRepeatMisses =
    last && before.length >= 2 ? [...count(before)].filter(([id, n]) => n >= 2 && !(last.missedIds ?? []).includes(id)).map(([id]) => id).sort((a, b) => a - b) : [];

  const byTempo = new Map<number, number[]>();
  for (const t of tests) byTempo.set(round2(t.tempo), [...(byTempo.get(round2(t.tempo)) ?? []), t.accuracy ?? 0]);
  const passes = tests.filter((t) => isPassingTest(t, rules));

  // the session: attempts (any unit) back from now with no gap longer than SESSION_GAP_MIN
  const gap = SESSION_GAP_MIN * 60_000;
  let start = all.length;
  let prevAt = ctx.now;
  for (let i = all.length - 1; i >= 0; i--) {
    const end = all[i].at + (all[i].durationSec ?? 0) * 1000;
    if (prevAt - end > gap) break;
    start = i;
    prevAt = all[i].at;
  }
  const session = all.slice(start);
  const sessionTests = realTests(session);
  const firstAt = session[0]?.at;

  let previous: CoachEvidence['previous'];
  if (ctx.previous) {
    const prev = all.filter((a) => a.unit === ctx.previous!.key);
    const prevTests = realTests(prev);
    const lastPrev = prev[prev.length - 1];
    previous = {
      name: ctx.previous.name,
      stage: stageFor(prev, rules).stage,
      daysSince: lastPrev ? (ctx.now - lastPrev.at) / 86_400_000 : null,
      lastTestPassed: prevTests.length ? isPassingTest(prevTests[prevTests.length - 1], rules) : null,
    };
  }

  return {
    unit: {
      attempts: mine.length,
      tests: tests.length,
      practises: mine.filter((a) => a.mode === 'practise').length,
      stage: progress.stage,
      streak: progress.streak,
      firstTest: tests[0] && summarize(tests[0], rules),
      lastTest: last && summarize(last, rules),
      consecutivePasses,
      consecutiveFails,
      timingBiasMs: bias(tests.slice(-3)),
      firstTimingBiasMs: tests.length > 3 ? bias(tests.slice(0, 3)) : null,
      repeatMissed,
      fixedRepeatMisses,
      tempoAccuracy: [...byTempo].map(([tempo, accs]) => ({ tempo, accuracy: mean(accs), tests: accs.length })).sort((a, b) => a.tempo - b.tempo),
      bestPassTempo: passes.length ? Math.max(...passes.map((p) => p.tempo)) : 0,
      firstPassTempo: passes.length ? passes[0].tempo : 0,
    },
    previous,
    session: {
      minutes: firstAt === undefined ? 0 : Math.max(0, (ctx.now - firstAt) / 60_000),
      attempts: session.length,
      tests: sessionTests.length,
      earlyAccuracy: sessionTests.length >= 6 ? mean(sessionTests.slice(0, 3).map((t) => t.accuracy ?? 0)) : null,
      lateAccuracy: sessionTests.length >= 6 ? mean(sessionTests.slice(-3).map((t) => t.accuracy ?? 0)) : null,
    },
  };
}

// ------------------------------------------------------------------------------------ rules

export type CoachAction = RecommendationAction;

export interface CoachSuggestion extends Recommendation {
  /** the rule that produced it */
  rule: string;
  /** 0–1: how strongly the evidence supports it */
  confidence: number;
  /** what the coach looked at, in plain words */
  evidence: EvidenceItem[];
}

/** a declarative coaching rule: when it applies, what it suggests, why, and on what evidence */
export interface CoachRule {
  id: string;
  /** higher first when several apply */
  priority: number;
  applies(e: CoachEvidence, ctx: CoachContext): boolean;
  confidence(e: CoachEvidence, ctx: CoachContext): number;
  action(e: CoachEvidence, ctx: CoachContext): CoachAction;
  title(e: CoachEvidence, ctx: CoachContext): string;
  explain(e: CoachEvidence, ctx: CoachContext): string;
  evidence(e: CoachEvidence, ctx: CoachContext): EvidenceItem[];
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const tempoDown = (ctx: CoachContext) => round2(Math.max((ctx.tempoRules ?? DEFAULT_TEMPO_RULES).min, ctx.tempo - (ctx.tempoRules ?? DEFAULT_TEMPO_RULES).stepDown));
const tempoUp = (ctx: CoachContext) => round2(Math.min((ctx.tempoRules ?? DEFAULT_TEMPO_RULES).target, ctx.tempo + (ctx.tempoRules ?? DEFAULT_TEMPO_RULES).stepUp));
const lastTestItems = (e: CoachEvidence): EvidenceItem[] =>
  e.unit.lastTest
    ? [
        { label: 'last test, right notes', value: pct(e.unit.lastTest.accuracy) },
        { label: 'last test, on time', value: pct(e.unit.lastTest.timing) },
        { label: 'last test tempo', value: pct(e.unit.lastTest.tempo) },
      ]
    : [];

export const COACH_RULES: CoachRule[] = [
  {
    id: 'watch-demo',
    priority: 90,
    applies: (e) => e.unit.attempts === 0 || (e.unit.tests >= 2 && e.unit.consecutiveFails >= 2 && (e.unit.lastTest?.accuracy ?? 1) < 0.5),
    confidence: (e) => (e.unit.attempts === 0 ? 0.9 : 0.75),
    action: () => ({ kind: 'mode', mode: 'learn' }),
    title: (e) => (e.unit.attempts === 0 ? 'Watch it first' : 'Watch the demo again'),
    explain: (e) =>
      e.unit.attempts === 0
        ? 'No attempts on this part yet. Learn mode shows which keys to press, in order, at a slow tempo.'
        : `Fewer than half the notes were right in the last ${e.unit.consecutiveFails} tests. Seeing the keys again before the next try usually helps.`,
    evidence: (e) => [{ label: 'attempts on this part', value: String(e.unit.attempts) }, ...lastTestItems(e)],
  },
  {
    id: 'rhythm-only',
    priority: 80,
    applies: (e) => !!e.unit.lastTest && !e.unit.lastTest.passed && ((e.unit.lastTest.accuracy >= 0.9 && e.unit.lastTest.timing < 0.75) || (e.unit.timingBiasMs !== null && Math.abs(e.unit.timingBiasMs) >= 60 && e.unit.lastTest.accuracy >= 0.8)),
    confidence: (e) => clamp01(0.55 + (e.unit.lastTest!.accuracy - e.unit.lastTest!.timing) * 0.8 + (e.unit.timingBiasMs !== null ? Math.min(0.2, Math.abs(e.unit.timingBiasMs) / 500) : 0)),
    action: () => ({ kind: 'mode', mode: 'rhythm' }),
    title: () => 'Rhythm only, for a few rounds',
    explain: (e) =>
      `The keys are right (${pct(e.unit.lastTest!.accuracy)}) but ${pct(e.unit.lastTest!.timing)} were on time` +
      (e.unit.timingBiasMs !== null && Math.abs(e.unit.timingBiasMs) >= 30 ? `, typically ${ms(e.unit.timingBiasMs)}` : '') +
      '. Rhythm mode drills the timing alone; any key counts.',
    evidence: (e) => [...lastTestItems(e), ...(e.unit.timingBiasMs !== null ? [{ label: 'typical offset (last 3 tests)', value: ms(e.unit.timingBiasMs) }] : [])],
  },
  {
    id: 'split-segment',
    priority: 75,
    applies: (e, ctx) => e.unit.repeatMissed.length >= 2 && e.unit.tests >= 2 && (ctx.canSplit || ctx.canShrink),
    confidence: (e) => clamp01(0.5 + 0.1 * e.unit.repeatMissed.length),
    action: (_e, ctx) => (ctx.canSplit ? { kind: 'split' } : { kind: 'smaller' }),
    title: (_e, ctx) => (ctx.canSplit ? 'Split this part in two' : 'Use smaller sections'),
    explain: (e) => `${e.unit.repeatMissed.length} notes were missed in more than one of your last tests. A shorter part lets you drill exactly those.`,
    evidence: (e) => [
      { label: 'notes missed in 2+ of the last 3 tests', value: String(e.unit.repeatMissed.length) },
      { label: 'tests on this part', value: String(e.unit.tests) },
    ],
  },
  {
    id: 'bpm-down',
    priority: 70,
    applies: (e, ctx) => e.unit.consecutiveFails >= (ctx.tempoRules ?? DEFAULT_TEMPO_RULES).failsToSlowDown && tempoDown(ctx) < ctx.tempo,
    confidence: (e) => clamp01(0.5 + 0.12 * e.unit.consecutiveFails),
    action: (_e, ctx) => ({ kind: 'tempo', to: tempoDown(ctx) }),
    title: (_e, ctx) => `Slow down to ${pct(tempoDown(ctx))}`,
    explain: (e, ctx) => {
      const faster = e.unit.tempoAccuracy.filter((t) => t.tempo < ctx.tempo - 0.01 && t.accuracy > (e.unit.lastTest?.accuracy ?? 0) + 0.05);
      return (
        `The last ${e.unit.consecutiveFails} tests at ${pct(ctx.tempo)} did not pass.` +
        (faster.length ? ` At ${pct(faster[faster.length - 1].tempo)} you averaged ${pct(faster[faster.length - 1].accuracy)} right notes.` : ' A slower tempo gives each move more time.')
      );
    },
    evidence: (e, ctx) => [
      { label: 'tests in a row not passed', value: String(e.unit.consecutiveFails) },
      { label: 'current tempo', value: pct(ctx.tempo) },
      ...e.unit.tempoAccuracy.map((t) => ({ label: `right notes at ${pct(t.tempo)}`, value: `${pct(t.accuracy)} (${t.tests} test${t.tests > 1 ? 's' : ''})` })),
    ],
  },
  {
    id: 'bpm-up',
    priority: 65,
    applies: (e, ctx) => e.unit.consecutivePasses >= (ctx.tempoRules ?? DEFAULT_TEMPO_RULES).passesToSpeedUp && tempoUp(ctx) > ctx.tempo,
    confidence: (e) => clamp01(0.55 + 0.1 * e.unit.consecutivePasses),
    action: (_e, ctx) => ({ kind: 'tempo', to: tempoUp(ctx) }),
    title: (_e, ctx) => `Speed up to ${pct(tempoUp(ctx))}`,
    explain: (e, ctx) => `${e.unit.consecutivePasses} passing tests in a row at ${pct(ctx.tempo)}. A small step up keeps it challenging.`,
    evidence: (e, ctx) => [{ label: 'passing tests in a row', value: String(e.unit.consecutivePasses) }, { label: 'current tempo', value: pct(ctx.tempo) }, ...lastTestItems(e)],
  },
  {
    id: 'review-previous',
    priority: 60,
    applies: (e) =>
      !!e.previous && (e.previous.stage === 'mastered' || e.previous.stage === 'passed') && ((e.previous.daysSince ?? 0) >= 2 || e.previous.lastTestPassed === false),
    confidence: (e) => (e.previous!.lastTestPassed === false ? 0.7 : clamp01(0.45 + 0.05 * (e.previous!.daysSince ?? 0))),
    action: () => ({ kind: 'previous' }),
    title: (e) => `Review ${e.previous!.name}`,
    explain: (e) =>
      e.previous!.lastTestPassed === false
        ? `${e.previous!.name} was passed before, but its latest test did not pass. A quick review keeps it solid.`
        : `${e.previous!.name} was last played ${Math.floor(e.previous!.daysSince ?? 0)} days ago. One run-through keeps it fresh.`,
    evidence: (e) => [
      { label: `${e.previous!.name} stage`, value: e.previous!.stage },
      { label: 'days since it was played', value: e.previous!.daysSince === null ? '–' : String(Math.floor(e.previous!.daysSince)) },
    ],
  },
  {
    id: 'combine',
    priority: 55,
    applies: (e) => !!e.previous && (e.unit.stage === 'passed' || e.unit.stage === 'mastered') && e.previous.stage === 'mastered' && e.previous.lastTestPassed !== false,
    confidence: (e) => (e.unit.stage === 'mastered' ? 0.75 : 0.6),
    action: () => ({ kind: 'combine' }),
    title: (e) => `Join with ${e.previous!.name}`,
    explain: (e) => `${e.previous!.name} is mastered and this part is ${e.unit.stage}. Playing them together builds the join between them.`,
    evidence: (e) => [
      { label: 'this part', value: e.unit.stage },
      { label: e.previous!.name, value: e.previous!.stage },
    ],
  },
  {
    id: 'take-break',
    priority: 40,
    applies: (e) => e.session.minutes >= 25 && e.session.earlyAccuracy !== null && e.session.lateAccuracy !== null && e.session.lateAccuracy <= e.session.earlyAccuracy - 0.1,
    confidence: (e) => clamp01(0.4 + (e.session.earlyAccuracy! - e.session.lateAccuracy!) + Math.min(0.2, (e.session.minutes - 25) / 100)),
    action: () => ({ kind: 'break' }),
    title: () => 'Maybe take a short break',
    explain: (e) =>
      `You have practised for ${Math.round(e.session.minutes)} minutes, and your last three tests averaged ${pct(e.session.lateAccuracy!)} right notes against ${pct(e.session.earlyAccuracy!)} for your first three. A few minutes away often helps it settle. Only a suggestion.`,
    evidence: (e) => [
      { label: 'minutes this session', value: String(Math.round(e.session.minutes)) },
      { label: 'first three tests, right notes', value: pct(e.session.earlyAccuracy!) },
      { label: 'last three tests, right notes', value: pct(e.session.lateAccuracy!) },
    ],
  },
];

/** suggestion kinds the rules cover; flow steps from recommend() fill in the rest */
const RULE_KINDS = new Set(['tempo', 'split', 'smaller', 'previous', 'combine', 'break']);

/**
 * Language the coach never uses: it reports the playing, never the learner's feelings or state.
 * Tests run every rule on many generated histories against this list.
 */
export const BANNED_PHRASES: RegExp[] = [
  /\byou(?:'re| are| seem| look| must be| sound| feel)(?: so| very| a bit| getting)?\s+(?:frustrated|bored|tired|annoyed|upset|angry|stressed|sad|lazy|struggling|overwhelmed|exhausted|discouraged|nervous)\b/i,
  /\b(?:frustrat\w*|bored\w*|boring|tired|exhausted|lazy|give up|failure|failing at)\b/i,
];

export function violatesTone(text: string): boolean {
  return BANNED_PHRASES.some((r) => r.test(text));
}

export interface CoachMessage {
  id: string;
  text: string;
  evidence: EvidenceItem[];
}

/** specific, factual encouragement: what measurably got better (never generic praise) */
export function encouragement(e: CoachEvidence, ctx: CoachContext): CoachMessage[] {
  const out: CoachMessage[] = [];
  const name = ctx.unit.name;
  const { firstTest: first, lastTest: last } = e.unit;
  if (first && last && last.at > first.at) {
    if (last.timing - first.timing >= 0.08)
      out.push({ id: 'timing-up', text: `Timing improved from ${pct(first.timing)} to ${pct(last.timing)} on ${name}.`, evidence: [{ label: 'first test, on time', value: pct(first.timing) }, { label: 'last test, on time', value: pct(last.timing) }] });
    if (last.accuracy - first.accuracy >= 0.08)
      out.push({ id: 'accuracy-up', text: `Right notes went from ${pct(first.accuracy)} to ${pct(last.accuracy)} on ${name}.`, evidence: [{ label: 'first test, right notes', value: pct(first.accuracy) }, { label: 'last test, right notes', value: pct(last.accuracy) }] });
  }
  if (e.unit.bestPassTempo - e.unit.firstPassTempo >= 0.05)
    out.push({ id: 'tempo-up', text: `${name} now passes at ${pct(e.unit.bestPassTempo)} tempo, up from ${pct(e.unit.firstPassTempo)}.`, evidence: [{ label: 'first pass tempo', value: pct(e.unit.firstPassTempo) }, { label: 'best pass tempo', value: pct(e.unit.bestPassTempo) }] });
  if (e.unit.fixedRepeatMisses.length >= 1)
    out.push({
      id: 'fixed-misses',
      text: `The ${e.unit.fixedRepeatMisses.length === 1 ? 'note' : `${e.unit.fixedRepeatMisses.length} notes`} you kept missing in ${name} ${e.unit.fixedRepeatMisses.length === 1 ? 'was' : 'were'} right this time.`,
      evidence: [{ label: 'previously repeated misses now right', value: String(e.unit.fixedRepeatMisses.length) }],
    });
  if (e.unit.firstTimingBiasMs !== null && e.unit.timingBiasMs !== null && Math.abs(e.unit.firstTimingBiasMs) >= 50 && Math.abs(e.unit.timingBiasMs) <= Math.abs(e.unit.firstTimingBiasMs) / 2)
    out.push({ id: 'bias-down', text: `Your presses are closer to the beat: from ${ms(e.unit.firstTimingBiasMs)} to ${ms(e.unit.timingBiasMs)} on ${name}.`, evidence: [{ label: 'first tests, typical offset', value: ms(e.unit.firstTimingBiasMs) }, { label: 'last tests, typical offset', value: ms(e.unit.timingBiasMs) }] });
  if (e.unit.consecutivePasses >= 2) out.push({ id: 'streak', text: `${e.unit.consecutivePasses} passing tests in a row on ${name}.`, evidence: [{ label: 'passing tests in a row', value: String(e.unit.consecutivePasses) }] });
  return out.slice(0, 2);
}

export interface CoachOutput {
  suggestions: CoachSuggestion[];
  encouragement: CoachMessage[];
  evidence: CoachEvidence;
}

/**
 * Run the rules. Suggestions come ordered by priority × confidence; the practice-flow steps
 * (watch → practise → test → retry / move on, from recommend()) fill in where no rule spoke.
 */
export function coach(ctx: CoachContext, rules: CoachRule[] = COACH_RULES): CoachOutput {
  const e = gatherEvidence(ctx);
  const fired: CoachSuggestion[] = rules
    .filter((r) => r.applies(e, ctx))
    .map((r) => ({
      id: r.id,
      rule: r.id,
      title: r.title(e, ctx),
      reason: r.explain(e, ctx),
      action: r.action(e, ctx),
      confidence: Math.round(r.confidence(e, ctx) * 100) / 100,
      evidence: r.evidence(e, ctx),
      _p: r.priority,
    }))
    .sort((a, b) => b._p * (0.5 + b.confidence) - a._p * (0.5 + a.confidence))
    .map(({ _p, ...s }) => s);
  const kinds = new Set(fired.map((s) => s.action.kind));
  const mine = ctx.attempts.filter((a) => a.unit === ctx.unit.key);
  const flow = recommend({ attempts: mine, tempo: ctx.tempo, hasNext: ctx.hasNext, canShrink: ctx.canShrink, mastery: ctx.mastery, tempoRules: ctx.tempoRules })
    .filter((r) => !RULE_KINDS.has(r.action.kind) && !(r.action.kind === 'mode' && kinds.has('mode') && fired.some((f) => f.action.kind === 'mode' && f.action.mode === (r.action as { mode: string }).mode)))
    .filter((r) => !(fired.some((f) => f.rule === 'watch-demo') && r.id === 'watch'))
    .map((r) => ({ ...r, rule: `flow:${r.id}`, confidence: 0.5, evidence: lastTestItems(e) }));
  return { suggestions: [...fired, ...flow], encouragement: encouragement(e, ctx), evidence: e };
}
