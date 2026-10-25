import { describe, it, expect } from 'vitest';
import { METRIC_TYPES, MetricEventSchema, deriveMetrics, type MetricEvent } from './metrics';

const H = 3_600_000;
const D = 24 * H;
const T0 = Date.UTC(2026, 9, 1, 9);
let n = 0;
const ev = <T extends MetricEvent['type']>(type: T, at: number, extra: Record<string, unknown> = {}) => ({ id: `e${++n}`, type, at, songId: 's1', ...extra }) as MetricEvent;

describe('metrics events (§14)', () => {
  it('the schema covers every planned event and rejects malformed ones', () => {
    expect(METRIC_TYPES.sort()).toEqual(
      ['attempt_completed', 'export_completed', 'export_started', 'lesson_started', 'performance_session', 'recommendation_accepted', 'recommendation_shown', 'segment_mastered', 'song_completed', 'step_started', 'tempo_changed'].sort(),
    );
    expect(MetricEventSchema.safeParse({ id: 'x', at: 1, type: 'tempo_changed', from: 0.6, to: 0.7 }).success).toBe(true);
    expect(MetricEventSchema.safeParse({ id: 'x', at: 1, type: 'tempo_changed', from: 'fast' }).success).toBe(false);
    expect(MetricEventSchema.safeParse({ id: 'x', at: 1, type: 'page_view', url: '/' }).success).toBe(false); // nothing beyond the plan
    expect(MetricEventSchema.safeParse({ id: 'x', at: 1, type: 'attempt_completed', unit: 'n0-9', mode: 'test', passed: true, accuracy: 1.4, durationSec: 3 }).success).toBe(false);
  });

  it('derived metrics', () => {
    const events: MetricEvent[] = [
      ev('lesson_started', T0),
      ev('step_started', T0 + 60_000, { unit: 'u1', mode: 'learn', tempo: 0.6 }),
      ev('attempt_completed', T0 + 5 * 60_000, { unit: 'u1', mode: 'test', passed: false, accuracy: 0.7, durationSec: 30 }),
      ev('attempt_completed', T0 + 12 * 60_000, { unit: 'u1', mode: 'test', passed: true, accuracy: 0.96, durationSec: 30 }),
      ev('segment_mastered', T0 + 20 * 60_000, { unit: 'u1' }),
      ev('recommendation_shown', T0 + 21 * 60_000, { rule: 'bpm-up' }),
      ev('recommendation_accepted', T0 + 21 * 60_000, { rule: 'bpm-up', accepted: true }),
      // the next day, and three days later
      ev('attempt_completed', T0 + D, { unit: 'u2', mode: 'practise', passed: false, durationSec: 60 }),
      ev('attempt_completed', T0 + 4 * D, { unit: 'u2', mode: 'test', passed: true, accuracy: 0.97, durationSec: 60 }),
      ev('song_completed', T0 + 4 * D + 1000),
      ev('export_started', T0 + 4 * D + 2000, { job: 'j1', aspect: '9:16', mode: 'performance' }),
      ev('export_completed', T0 + 4 * D + 2000 + 3 * 60_000, { job: 'j1', ok: true }),
      ev('export_started', T0 + 4 * D + H, { job: 'j2', aspect: '16:9', mode: 'learning' }),
    ];
    const m = deriveMetrics(events, 0);
    expect(m.timeToFirstPassMin).toBe(12);
    expect(m.masteryRate).toBe(0.5); // u1 of u1, u2
    expect(m.songsCompleted).toBe(1);
    expect(m.practiceDays).toBe(3);
    expect(m.repeatPracticeDays).toBe(2);
    expect(m.returnEveryDays).toBe(2); // gaps of 1 and 3 days
    expect(m.sessions).toBe(4);
    expect(m.exportsStarted).toBe(2);
    expect(m.exportsCompleted).toBe(1);
    expect(m.repeatExports).toBe(1);
    expect(m.timeToExportMin).toBe(3);
    expect(m.recommendationsShown).toBe(1);
    expect(m.recommendationsAccepted).toBe(1);
    expect(m.practiceMinutes).toBe(3);
  });

  it('no events, no numbers (never invented)', () => {
    const m = deriveMetrics([], 0);
    expect(m).toMatchObject({ timeToFirstPassMin: null, masteryRate: null, practiceDays: 0, sessions: 0, returnEveryDays: null });
  });
});
