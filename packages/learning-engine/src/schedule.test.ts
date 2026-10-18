import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { buildBracketPlan, bracketLabel, type BracketStep } from './schedule';

const fmt = (steps: BracketStep[]) => steps.map((s) => (s.from === s.to ? `${s.from + 1}` : `${s.from + 1}-${s.to + 1}`));

describe('bracketed practice plan', () => {
  it('reproduces Master Doc §4.2 verbatim for 4 sections (with joins)', () => {
    expect(fmt(buildBracketPlan(4))).toEqual(['1', '2', '1-2', '3', '2-3', '1-3', '4', '3-4', '1-4']);
  });

  it('without pairwise joins: 1, 2, 1–2, 3, 1–3, 4, 1–4', () => {
    expect(fmt(buildBracketPlan(4, { joinPrevious: false }))).toEqual(['1', '2', '1-2', '3', '1-3', '4', '1-4']);
  });

  it('long songs cap the build-up at the window and review from the start', () => {
    const plan = buildBracketPlan(10, { window: 4, reviewEvery: 4 });
    const builds = plan.filter((s) => s.kind === 'build');
    expect(Math.max(...builds.map((s) => s.to - s.from + 1))).toBe(4);
    const reviews = plan.filter((s) => s.kind === 'review');
    expect(reviews.map((s) => [s.from, s.to])).toEqual([[0, 7], [0, 9]]); // after section 8, then the full song
    expect(plan[plan.length - 1]).toMatchObject({ from: 0, to: 9 });
  });

  it('window = Infinity always builds up from section 1', () => {
    const plan = buildBracketPlan(6, { window: Infinity });
    expect(plan.filter((s) => s.kind === 'build').every((s) => s.from === 0)).toBe(true);
  });

  it('single section and labels', () => {
    expect(buildBracketPlan(1)).toEqual([{ kind: 'new', from: 0, to: 0 }]);
    expect(buildBracketPlan(0)).toEqual([]);
    expect(bracketLabel({ kind: 'build', from: 0, to: 2 })).toBe('Build up · Sections 1–3');
    expect(bracketLabel({ kind: 'new', from: 4, to: 4 })).toBe('New · Section 5');
  });

  it('property: every section is learnt before any range containing it, ranges are valid, the song ends whole', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 40 }), fc.boolean(), fc.integer({ min: 2, max: 8 }), fc.integer({ min: 2, max: 8 }), (n, join, window, reviewEvery) => {
        const plan = buildBracketPlan(n, { joinPrevious: join, window, reviewEvery });
        const learnt = new Set<number>();
        for (let i = 0; i < plan.length; i++) {
          const s = plan[i];
          expect(s.from).toBeGreaterThanOrEqual(0);
          expect(s.to).toBeLessThan(n);
          expect(s.from).toBeLessThanOrEqual(s.to);
          if (s.kind === 'new') learnt.add(s.from);
          for (let k = s.from; k <= s.to; k++) expect(learnt.has(k)).toBe(true);
          if (i > 0) expect([plan[i - 1].from, plan[i - 1].to]).not.toEqual([s.from, s.to]);
        }
        expect(learnt.size).toBe(n);
        expect(plan[plan.length - 1]).toMatchObject({ from: 0, to: n - 1 });
        expect(plan.length).toBeLessThanOrEqual(4 * n); // grows linearly, not quadratically
      }),
    );
  });
});
