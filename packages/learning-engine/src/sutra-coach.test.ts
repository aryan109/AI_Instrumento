import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { coach, encouragement, gatherEvidence, violatesTone, SESSION_GAP_MIN, type CoachAttempt, type CoachContext } from './coach';

const MIN = 60_000;
const T0 = Date.UTC(2026, 9, 21, 10);

const test = (unit: string, at: number, accuracy: number, timing: number, extra: Partial<CoachAttempt> = {}): CoachAttempt => ({
  unit,
  mode: 'test',
  tempo: 0.8,
  at,
  accuracy,
  timing,
  missed: 0,
  criticalMissed: 0,
  durationSec: 20,
  ...extra,
});

const ctx = (attempts: CoachAttempt[], over: Partial<CoachContext> = {}): CoachContext => ({
  unit: { key: 'n10-20', name: 'Section 3 · C' },
  previous: { key: 'n0-9', name: 'Section 2 · B' },
  attempts,
  tempo: 0.8,
  now: (attempts.length ? Math.max(...attempts.map((a) => a.at)) : T0) + MIN,
  hasNext: true,
  canShrink: true,
  canSplit: true,
  ...over,
});

const ids = (c: CoachContext) => coach(c).suggestions.map((s) => s.rule);

describe('Sutra coach evidence (P5.4)', () => {
  it('aggregates per-unit tests, timing bias, repeat misses, tempo vs accuracy and the session', () => {
    const offs = (m: number) => Array.from({ length: 10 }, (_, i) => m + (i - 5) * 4);
    const e = gatherEvidence(
      ctx([
        { unit: 'n0-9', mode: 'test', tempo: 0.8, at: T0 - 3 * 86_400_000, accuracy: 1, timing: 1 },
        test('n10-20', T0, 0.6, 0.5, { tempo: 1, missedIds: [3, 4, 9], offsetsMs: offs(80) }),
        test('n10-20', T0 + 2 * MIN, 0.7, 0.6, { tempo: 0.8, missedIds: [3, 4], offsetsMs: offs(70) }),
        test('n10-20', T0 + 4 * MIN, 0.75, 0.7, { tempo: 0.8, missedIds: [4], offsetsMs: offs(60) }),
      ]),
    );
    expect(e.unit.tests).toBe(3);
    expect(e.unit.consecutiveFails).toBe(3);
    expect(e.unit.repeatMissed).toEqual([3, 4]);
    expect(e.unit.timingBiasMs).toBeCloseTo(68, 0);
    expect(e.unit.tempoAccuracy).toEqual([
      { tempo: 0.8, accuracy: 0.725, tests: 2 },
      { tempo: 1, accuracy: 0.6, tests: 1 },
    ]);
    expect(e.session.attempts).toBe(3); // the earlier day's attempt is another session
    expect(e.session.minutes).toBeCloseTo(5, 5);
    expect(e.previous).toMatchObject({ name: 'Section 2 · B', stage: 'passed', lastTestPassed: true });
    expect(Math.floor(e.previous!.daysSince!)).toBe(3);
  });

  it(`a gap of more than ${SESSION_GAP_MIN} minutes starts a new session`, () => {
    const e = gatherEvidence(ctx([test('n10-20', T0, 0.9, 0.9), test('n10-20', T0 + 40 * MIN, 0.9, 0.9)]));
    expect(e.session.attempts).toBe(1);
  });
});

describe('Sutra coach rules', () => {
  it('watch the demo when nothing has been tried yet', () => {
    const out = coach(ctx([]));
    expect(out.suggestions[0]).toMatchObject({ rule: 'watch-demo', action: { kind: 'mode', mode: 'learn' } });
    expect(out.suggestions[0].evidence.length).toBeGreaterThan(0);
  });

  it('right keys, late presses → rhythm only, with the measured offset', () => {
    const offs = Array.from({ length: 12 }, (_, i) => 85 + i);
    const s = coach(ctx([test('n10-20', T0, 0.96, 0.62, { offsetsMs: offs })])).suggestions[0];
    expect(s.rule).toBe('rhythm-only');
    expect(s.action).toEqual({ kind: 'mode', mode: 'rhythm' });
    expect(s.reason).toContain('96%');
    expect(s.reason).toContain('ms late');
    expect(s.confidence).toBeGreaterThan(0.6);
  });

  it('two fails in a row → slower tempo; repeat misses → split the segment', () => {
    const out = coach(ctx([test('n10-20', T0, 0.7, 0.8, { missedIds: [5, 6] }), test('n10-20', T0 + MIN, 0.72, 0.8, { missedIds: [5, 6, 7] })]));
    const rules = out.suggestions.map((s) => s.rule);
    expect(rules).toContain('bpm-down');
    expect(rules).toContain('split-segment');
    expect(out.suggestions.find((s) => s.rule === 'bpm-down')!.action).toEqual({ kind: 'tempo', to: 0.7 });
    expect(out.suggestions.find((s) => s.rule === 'split-segment')!.action).toEqual({ kind: 'split' });
    const tooFewNotes = coach(ctx([test('n10-20', T0, 0.7, 0.8, { missedIds: [5, 6] }), test('n10-20', T0 + MIN, 0.72, 0.8, { missedIds: [5, 6] })], { canSplit: false }));
    expect(tooFewNotes.suggestions.find((s) => s.rule === 'split-segment')!.action).toEqual({ kind: 'smaller' });
  });

  it('two passes in a row below full tempo → speed up', () => {
    const s = coach(ctx([test('n10-20', T0, 0.98, 0.95), test('n10-20', T0 + MIN, 1, 0.96)]));
    expect(s.suggestions.find((x) => x.rule === 'bpm-up')!.action).toEqual({ kind: 'tempo', to: 0.85 });
  });

  it('review the previous part when it has gone stale or slipped; combine once both are solid', () => {
    const prevOld = [1, 2, 3].map((i) => ({ ...test('n0-9', T0 - 4 * 86_400_000 + i * MIN, 1, 1) }));
    expect(ids(ctx([...prevOld, test('n10-20', T0, 0.8, 0.8)]))).toContain('review-previous');
    const prevNow = [1, 2, 3].map((i) => test('n0-9', T0 + i * MIN, 1, 1));
    const out = ids(ctx([...prevNow, test('n10-20', T0 + 10 * MIN, 1, 0.98)]));
    expect(out).toContain('combine');
    expect(out).not.toContain('review-previous');
  });

  it('a long session with falling accuracy → a break, as a suggestion only', () => {
    const accs = [0.95, 0.94, 0.96, 0.9, 0.82, 0.8, 0.78];
    const attempts = accs.map((a, i) => test(i % 2 ? 'n10-20' : 'n30-40', T0 + i * 5 * MIN, a, 0.9));
    const s = coach(ctx(attempts)).suggestions.find((x) => x.rule === 'take-break')!;
    expect(s.action).toEqual({ kind: 'break' });
    expect(s.reason).toContain('31 minutes'); // first test to now
    expect(s.reason).toContain('Only a suggestion');
    // short sessions never suggest a break, however they go
    expect(ids(ctx(attempts.slice(0, 4).map((a, i) => ({ ...a, at: T0 + i * MIN }))))).not.toContain('take-break');
  });

  it('flow steps fill in where no rule spoke (practise → test → retry / move on)', () => {
    const out = coach(ctx([{ unit: 'n10-20', mode: 'learn', tempo: 0.6, at: T0 }]));
    expect(out.suggestions[0]).toMatchObject({ rule: 'flow:practise', action: { kind: 'mode', mode: 'practise' } });
  });
});

describe('Sutra coach encouragement', () => {
  it('is specific: what improved, from what, to what, where', () => {
    const e = ctx([test('n10-20', T0, 0.9, 0.72), test('n10-20', T0 + MIN, 0.92, 0.88)]);
    const msgs = encouragement(gatherEvidence(e), e);
    expect(msgs[0].text).toBe('Timing improved from 72% to 88% on Section 3 · C.');
  });

  it('notices repeatedly missed notes that are now right', () => {
    const e = ctx([test('n10-20', T0, 0.8, 0.9, { missedIds: [4, 7] }), test('n10-20', T0 + MIN, 0.82, 0.9, { missedIds: [4, 7] }), test('n10-20', T0 + 2 * MIN, 0.83, 0.9, { missedIds: [] })]);
    expect(encouragement(gatherEvidence(e), e).map((m) => m.text)).toContain('The 2 notes you kept missing in Section 3 · C were right this time.');
  });

  it('says nothing when nothing measurably improved', () => {
    const e = ctx([test('n10-20', T0, 0.8, 0.8), test('n10-20', T0 + MIN, 0.81, 0.8)]);
    expect(encouragement(gatherEvidence(e), e)).toEqual([]);
  });
});

describe('Sutra coach tone', () => {
  it('the banned-phrase guard catches feelings-talk', () => {
    expect(violatesTone('You are frustrated, take a break')).toBe(true);
    expect(violatesTone("You're bored of this part")).toBe(true);
    expect(violatesTone('You seem tired.')).toBe(true);
    expect(violatesTone('Timing improved from 72% to 88% on Section 3.')).toBe(false);
  });

  const attempt = fc.record({
    unit: fc.constantFrom('n10-20', 'n0-9', 'n30-40'),
    mode: fc.constantFrom('learn', 'practise', 'test', 'test', 'test', 'rhythm') as fc.Arbitrary<CoachAttempt['mode']>,
    tempo: fc.constantFrom(0.5, 0.6, 0.7, 0.8, 0.9, 1),
    dt: fc.integer({ min: 0, max: 40 * MIN }),
    accuracy: fc.double({ min: 0, max: 1, noNaN: true }),
    timing: fc.double({ min: 0, max: 1, noNaN: true }),
    criticalMissed: fc.integer({ min: 0, max: 2 }),
    missedIds: fc.array(fc.integer({ min: 0, max: 12 }), { maxLength: 5 }),
    offsetsMs: fc.array(fc.integer({ min: -200, max: 200 }), { maxLength: 16 }),
    groupsTotal: fc.integer({ min: 1, max: 20 }),
    cleanGroups: fc.integer({ min: 0, max: 20 }),
  });

  it('no suggestion, explanation, evidence or encouragement ever uses banned phrases (property)', () => {
    fc.assert(
      fc.property(fc.array(attempt, { maxLength: 24 }), fc.constantFrom(0.5, 0.8, 1), fc.boolean(), fc.boolean(), (raw, tempo, hasNext, canSplit) => {
        let at = T0;
        const attempts = raw.map(({ dt, ...a }) => ({ ...a, at: (at += dt), durationSec: 20 }));
        const out = coach(ctx(attempts, { tempo, hasNext, canSplit, now: at + MIN }));
        const texts = [
          ...out.suggestions.flatMap((s) => [s.title, s.reason, ...s.evidence.flatMap((x) => [x.label, x.value])]),
          ...out.encouragement.flatMap((m) => [m.text, ...m.evidence.flatMap((x) => [x.label, x.value])]),
        ];
        for (const t of texts) expect(violatesTone(t), t).toBe(false);
        for (const s of out.suggestions) {
          expect(s.reason.length).toBeGreaterThan(10);
          expect(s.confidence).toBeGreaterThanOrEqual(0);
          expect(s.confidence).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 400, seed: 20261021 },
    );
  });

  it('snapshot of the coach on fixed histories (wording review)', () => {
    const scenarios: Record<string, CoachContext> = {
      empty: ctx([]),
      lateButRight: ctx([test('n10-20', T0, 0.96, 0.62, { offsetsMs: Array.from({ length: 12 }, (_, i) => 85 + i) })]),
      twoFails: ctx([test('n10-20', T0, 0.7, 0.8, { missedIds: [5, 6] }), test('n10-20', T0 + MIN, 0.72, 0.8, { missedIds: [5, 6, 7] })]),
      twoPasses: ctx([test('n10-20', T0, 0.98, 0.95), test('n10-20', T0 + MIN, 1, 0.96)]),
      longSession: ctx([0.95, 0.94, 0.96, 0.9, 0.82, 0.8, 0.78].map((a, i) => test(i % 2 ? 'n10-20' : 'n30-40', T0 + i * 5 * MIN, a, 0.9))),
    };
    const snap = Object.fromEntries(
      Object.entries(scenarios).map(([k, c]) => {
        const out = coach(c);
        return [k, { suggestions: out.suggestions.map((s) => `${s.rule} (${s.confidence}): ${s.title} — ${s.reason}`), encouragement: out.encouragement.map((m) => m.text) }];
      }),
    );
    for (const v of Object.values(snap)) for (const t of [...v.suggestions, ...v.encouragement]) expect(violatesTone(t)).toBe(false);
    expect(snap).toMatchSnapshot();
  });
});
