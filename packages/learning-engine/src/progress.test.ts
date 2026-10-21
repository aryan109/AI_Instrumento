import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Timeline } from '@keysutra/timeline-schema';
import {
  stageFor,
  isPassingTest,
  tempoSuggestion,
  recommend,
  criticalNoteIds,
  suggestedStartTempo,
  type AttemptLike,
} from './progress';
import { LiveRhythmSession, groupOnsets } from './modes';
import { estimateLatency } from './calibration';

let clock = 0;
const pass = (tempo = 0.75, extra: Partial<AttemptLike> = {}): AttemptLike => ({ mode: 'test', tempo, at: ++clock, accuracy: 1, timing: 0.95, criticalMissed: 0, ...extra });
const fail = (tempo = 0.75, extra: Partial<AttemptLike> = {}): AttemptLike => ({ mode: 'test', tempo, at: ++clock, accuracy: 0.7, timing: 0.6, criticalMissed: 1, ...extra });
const watch = (): AttemptLike => ({ mode: 'learn', tempo: 0.75, at: ++clock });
const practise = (clean: number, total = 10): AttemptLike => ({ mode: 'practise', tempo: 0.75, at: ++clock, cleanGroups: clean, groupsTotal: total });

const tl = JSON.parse(readFileSync(path.resolve(__dirname, '../../../fixtures/timelines/jan_gan_man_lead.v1.json'), 'utf8')) as Timeline;

describe('mastery (L3.4)', () => {
  it('notStarted → learning → passed → mastered', () => {
    expect(stageFor([]).stage).toBe('notStarted');
    expect(stageFor([watch()]).stage).toBe('learning');
    expect(stageFor([watch(), pass()]).stage).toBe('passed');
    expect(stageFor([pass(), pass(), pass()]).stage).toBe('mastered');
  });

  it('2 passes + 1 fail + 3 passes reaches mastered; the fail resets the streak', () => {
    const h = [pass(), pass(), fail()];
    expect(stageFor(h)).toMatchObject({ stage: 'passed', streak: 0 });
    h.push(pass(), pass());
    expect(stageFor(h).stage).toBe('passed');
    h.push(pass());
    expect(stageFor(h)).toMatchObject({ stage: 'mastered', streak: 3 });
  });

  it('any missed critical note blocks a pass', () => {
    expect(isPassingTest(pass(1, { criticalMissed: 1 }))).toBe(false);
    expect(stageFor([pass(1, { criticalMissed: 1 }), pass(1, { criticalMissed: 1 }), pass(1, { criticalMissed: 1 })]).stage).toBe('learning');
  });

  it('reports the gap of the latest failed test', () => {
    const p = stageFor([pass(0.75, { accuracy: 0.97, timing: 0.84, criticalMissed: 0 })]);
    expect(p.gap).toEqual({ timing: [0.84, 0.9] });
  });

  it('mastery is kept after a later slip (property: never lost once reached)', () => {
    fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 30 }), (seq) => {
        const h: AttemptLike[] = [];
        let reached = false;
        for (const ok of seq) {
          h.push(ok ? pass() : fail());
          const s = stageFor(h).stage;
          if (reached) expect(s).toBe('mastered');
          if (s === 'mastered') reached = true;
        }
      }),
    );
  });
});

describe('tempo progression (L3.5)', () => {
  it('+5% after two passes at the current tempo, capped at the target', () => {
    expect(tempoSuggestion([pass(0.75), pass(0.75)], 0.75)).toMatchObject({ direction: 'up', to: 0.8 });
    expect(tempoSuggestion([pass(0.98), pass(0.98)], 0.98)?.to).toBe(1);
    expect(tempoSuggestion([pass(1), pass(1)], 1)).toBeNull();
  });

  it('−10% after two failures, never below 40%', () => {
    expect(tempoSuggestion([fail(0.75), fail(0.75)], 0.75)).toMatchObject({ direction: 'down', to: 0.65 });
    expect(tempoSuggestion([fail(0.45), fail(0.45)], 0.45)?.to).toBe(0.4);
    expect(tempoSuggestion([fail(0.4), fail(0.4)], 0.4)).toBeNull();
  });

  it('only counts tests at the current tempo, and only changes at attempt boundaries', () => {
    expect(tempoSuggestion([pass(0.6), pass(0.75)], 0.75)).toBeNull();
    expect(tempoSuggestion([pass(0.75), watch(), practise(10), pass(0.75)], 0.75)?.direction).toBe('up');
  });

  it('suggests a beginner start tempo from note density', () => {
    const slow = [0, 1, 2, 3].map((t, i) => ({ ...tl.notes[0], id: i, start: t, end: t + 0.5 }));
    const fast = Array.from({ length: 20 }, (_, i) => ({ ...tl.notes[0], id: i, start: i * 0.2, end: i * 0.2 + 0.1 }));
    expect(suggestedStartTempo(slow, 100)).toBe(0.6);
    expect(suggestedStartTempo(fast, 100)).toBe(0.4);
    expect(suggestedStartTempo(fast, 60)).toBeCloseTo(0.67, 2); // 40 BPM floor
  });
});

describe('critical notes', () => {
  it('includes phrase-final notes and long notes, excludes short off-beat notes', () => {
    const crit = criticalNoteIds(tl);
    const phrases = new Map<number, number>();
    for (const n of tl.notes) phrases.set(n.phraseId, Math.max(phrases.get(n.phraseId) ?? -1, n.id));
    for (const id of phrases.values()) expect(crit.has(id)).toBe(true);
    expect(crit.size).toBeGreaterThan(5);
    expect(crit.size).toBeLessThan(tl.notes.length);
  });
});

describe('recommendations (L3.9)', () => {
  const ctx = (attempts: AttemptLike[], tempo = 0.75) => recommend({ attempts, tempo, hasNext: true, canShrink: true });

  it('walks a beginner from watching to practising to testing', () => {
    expect(ctx([])[0].action).toEqual({ kind: 'mode', mode: 'learn' });
    expect(ctx([watch()])[0].action).toEqual({ kind: 'mode', mode: 'practise' });
    expect(ctx([watch(), practise(5)])[0].action).toEqual({ kind: 'mode', mode: 'practise' });
    expect(ctx([watch(), practise(9)])[0].action).toEqual({ kind: 'mode', mode: 'test' });
  });

  it('right keys but poor timing → rhythm mode', () => {
    const r = ctx([pass(0.75, { accuracy: 0.95, timing: 0.6 })]);
    expect(r[0]).toMatchObject({ id: 'rhythm', action: { kind: 'mode', mode: 'rhythm' } });
    expect(r[0].reason).toContain('60%');
  });

  it('the same notes missed again → smaller sections or slower', () => {
    const r = ctx([fail(0.75, { missedIds: [3, 4, 9] }), fail(0.75, { missedIds: [3, 4] })]);
    expect(r.map((x) => x.id)).toEqual(expect.arrayContaining(['smaller', 'slower-misses']));
  });

  it('mastered → speed up or move on; every recommendation has a reason', () => {
    const r = ctx([pass(), pass(), pass()]);
    expect(r[0].action).toEqual({ kind: 'tempo', to: 0.8 });
    expect(r.some((x) => x.action.kind === 'next')).toBe(true);
    fc.assert(
      fc.property(fc.array(fc.constantFrom('p', 'f', 'w', 'r'), { maxLength: 12 }), (seq) => {
        const h = seq.map((s) => (s === 'p' ? pass() : s === 'f' ? fail() : s === 'w' ? watch() : practise(8)));
        const recs = ctx(h);
        expect(recs.length).toBeGreaterThan(0);
        for (const rec of recs) expect(rec.reason.length).toBeGreaterThan(10);
      }),
    );
  });
});

describe('rhythm-only session (L3.2)', () => {
  const notes = [0, 0.5, 1, 1.5].flatMap((t, i) => [
    { ...tl.notes[0], id: i * 2, pitch: 60, start: t, end: t + 0.3 },
    { ...tl.notes[0], id: i * 2 + 1, pitch: 64, start: t + 0.005, end: t + 0.3 },
  ]);
  const groups = groupOnsets(notes);

  it('a chord is one target and any key counts', () => {
    expect(groups).toHaveLength(4);
    const s = new LiveRhythmSession(groups, 1, 0.5);
    for (const g of groups) expect(s.tap(g.time + 0.01).kind).toBe('correct');
    expect(s.counts).toMatchObject({ total: 4, correct: 4, extra: 0 });
    expect(s.accuracy).toBe(1);
  });

  it('a mashed chord counts once; a double press = one hit + one extra', () => {
    const s = new LiveRhythmSession(groups, 1, 0.5);
    s.tap(0.0);
    expect(s.tap(0.01).kind).toBe('collapsed');
    expect(s.tap(0.2).kind).toBe('extra'); // 200 ms later, outside every window
    expect(s.counts).toMatchObject({ correct: 1, extra: 1 });
  });

  it('window caps at 40 and 200 BPM', () => {
    expect(new LiveRhythmSession(groups, 1, 60 / 40).windowSec).toBe(0.15); // 15% of 1.5 s = 225 ms → capped
    expect(new LiveRhythmSession(groups, 1, 60 / 200).windowSec).toBeCloseTo(0.045, 5); // 15% of 300 ms
    expect(new LiveRhythmSession(groups, 1, 60 / 400).windowSec).toBe(0.04);
    // at half tempo the real beat is twice as long
    expect(new LiveRhythmSession(groups, 0.5, 60 / 200).windowSec).toBeCloseTo(0.09, 5);
  });

  it('early/late classification, missed sweep and mean offset', () => {
    const s = new LiveRhythmSession(groups, 1, 0.5); // window 75 ms, on time within 37.5 ms
    s.tap(0 - 0.06); // early
    s.tap(0.5 + 0.05); // late
    s.sweep(10);
    expect(s.counts).toMatchObject({ early: 1, late: 1, missed: 2 });
    expect(s.meanOffsetMs).toBeCloseTo(-5, 0);
  });

  it('property: perfect taps always give 100%; extra taps never remove hits', () => {
    fc.assert(
      fc.property(fc.array(fc.float({ min: 0, max: 30, noNaN: true }), { minLength: 1, maxLength: 40 }), fc.array(fc.float({ min: 0, max: 30, noNaN: true }), { maxLength: 20 }), (times, junk) => {
        const ns = [...new Set(times.map((t) => Math.round(t * 10) / 10))].map((t, i) => ({ ...tl.notes[0], id: i, start: t, end: t + 0.05 }));
        const gs = groupOnsets(ns);
        const s = new LiveRhythmSession(gs, 1, 0.6);
        for (const g of gs) s.tap(g.time);
        expect(s.counts.correct).toBe(gs.length);
        const before = s.counts.correct;
        for (const j of junk) s.tap(j + 0.31);
        expect(s.counts.correct).toBe(before);
      }),
    );
  });
});

describe('latency calibration (L2.6)', () => {
  const clicks = Array.from({ length: 8 }, (_, i) => 1000 + i * 600);

  it('median offset of taps, robust to an outlier', () => {
    const taps = clicks.map((c, i) => c + 42 + (i % 2 ? 4 : -4));
    taps[3] = clicks[3] + 260; // one sloppy tap
    const r = estimateLatency(clicks, taps);
    expect(r.offsetMs).toBeGreaterThanOrEqual(38);
    expect(r.offsetMs).toBeLessThanOrEqual(46);
    expect(r.used).toBe(7);
    expect(r.reliable).toBe(true);
  });

  it('is unreliable with too few or scattered taps', () => {
    expect(estimateLatency(clicks, [clicks[0] + 30, clicks[1] + 30]).reliable).toBe(false);
    const scattered = clicks.map((c, i) => c + (i % 2 ? 150 : -150));
    expect(estimateLatency(clicks, scattered).reliable).toBe(false);
    expect(estimateLatency(clicks, []).used).toBe(0);
  });
});

describe('late-processed presses (busy page)', () => {
  it('test mode: a press whose timestamp is in the window wins back a note the sweep marked missed', async () => {
    const { LiveTestSession } = await import('./modes');
    const notes = [{ ...tl.notes[0], id: 1, pitch: 60, start: 1, end: 1.3 }];
    const s = new LiveTestSession(notes, 1);
    s.sweep(2); // processing ran ahead: marked missed
    expect(s.counts.missed).toBe(1);
    expect(s.press(60, 1.02).kind).toBe('correct'); // the event's own time was on time
    expect(s.counts).toMatchObject({ correct: 1, missed: 0, wrong: 0 });
    // a press that really was late is still wrong
    expect(s.press(60, 1.6).kind).toBe('wrong');
  });

  it('rhythm mode: same rule, and the sweep does not count a missed onset twice', () => {
    const groups = groupOnsets([{ ...tl.notes[0], id: 1, pitch: 60, start: 1, end: 1.3 }]);
    const s = new LiveRhythmSession(groups, 1, 0.6);
    expect(s.sweep(2)).toEqual([0]);
    expect(s.sweep(3)).toEqual([]);
    expect(s.tap(1.01).kind).toBe('correct');
    expect(s.counts).toMatchObject({ correct: 1, missed: 0 });
  });
});

describe('follow-me timing (L3.6)', () => {
  it('a steady performance at your own (slower) tempo is fully on time', async () => {
    const { followMeTiming } = await import('./modes');
    const expected = [0, 0.5, 1, 1.25, 1.5, 2.5];
    const played = expected.map((t) => 1000 + t * 2000); // exactly half speed
    const r = followMeTiming(expected, played);
    expect(r.tempoRatio).toBeCloseTo(0.5, 6);
    expect(r.timing).toBe(1);
  });

  it('uneven gaps are caught; a single slip does not change your tempo', async () => {
    const { followMeTiming } = await import('./modes');
    const expected = [0, 0.5, 1, 1.5, 2, 2.5, 3];
    const played = expected.map((t) => t * 1000);
    played[4] += 400; // one long hesitation
    const r = followMeTiming(expected, played);
    expect(r.tempoRatio).toBeCloseTo(1, 6);
    expect(r.total).toBe(6);
    expect(r.onTime).toBe(4); // the late note and the rushed one after it
  });

  it('one note: nothing to judge', async () => {
    const { followMeTiming } = await import('./modes');
    expect(followMeTiming([1], [500])).toMatchObject({ total: 0, timing: 1 });
  });
});

describe('follow-me wait session (eager)', () => {
  it('pressing the next note early jumps to it; practise mode still ignores early presses', async () => {
    const { WaitModeSession } = await import('./modes');
    const groups = [
      { time: 1, pitches: [60], noteIds: [0] },
      { time: 2, pitches: [62], noteIds: [1] },
    ];
    const eager = new WaitModeSession(groups, 0, 3, true);
    expect(eager.press(60)).toBe('correct'); // at t = 0, a second before the note
    expect(eager.time).toBeCloseTo(1, 2);
    expect(eager.press(64)).toBe('ignored'); // not the next note: no jump, no penalty while running
    expect(eager.press(62)).toBe('correct');
    expect(eager.stats).toMatchObject({ groupsDone: 2, cleanGroups: 2 });
    const practise = new WaitModeSession(groups, 0, 3);
    expect(practise.press(60)).toBe('ignored');
  });
});
