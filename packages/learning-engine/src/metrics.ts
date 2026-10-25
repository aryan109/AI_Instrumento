/**
 * Usage metrics (plan §14): local-first and privacy-respecting. Events are recorded on this device
 * only (and go to the sync server only if the learner turned sync on); opting out stops recording
 * altogether. The derived metrics answer the Master Doc §15 questions — time to first successful
 * passage, mastery rate, song completion, repeat-practice days, return frequency, exports.
 */
import { z } from 'zod';

const base = { id: z.string().min(1).max(80), at: z.number().int().nonnegative(), songId: z.string().max(200).optional() };

export const MetricEventSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('lesson_started'), lessonId: z.string().optional() }),
  z.object({ ...base, type: z.literal('step_started'), unit: z.string(), mode: z.enum(['learn', 'practise', 'test', 'rhythm']), tempo: z.number() }),
  z.object({ ...base, type: z.literal('attempt_completed'), unit: z.string(), mode: z.enum(['learn', 'practise', 'test', 'rhythm']), passed: z.boolean(), accuracy: z.number().min(0).max(1).optional(), durationSec: z.number().nonnegative() }),
  z.object({ ...base, type: z.literal('segment_mastered'), unit: z.string() }),
  z.object({ ...base, type: z.literal('song_completed') }),
  z.object({ ...base, type: z.literal('recommendation_shown'), rule: z.string() }),
  z.object({ ...base, type: z.literal('recommendation_accepted'), rule: z.string(), accepted: z.boolean() }),
  z.object({ ...base, type: z.literal('tempo_changed'), from: z.number(), to: z.number() }),
  z.object({ ...base, type: z.literal('export_started'), job: z.string(), aspect: z.string(), mode: z.string() }),
  z.object({ ...base, type: z.literal('export_completed'), job: z.string(), ok: z.boolean() }),
  z.object({ ...base, type: z.literal('performance_session'), seconds: z.number().nonnegative(), notes: z.number().int().nonnegative() }),
]);
export type MetricEvent = z.infer<typeof MetricEventSchema>;
export type MetricType = MetricEvent['type'];
export const METRIC_TYPES: MetricType[] = MetricEventSchema.options.map((o) => o.shape.type.value);

const DAY = 86_400_000;
/** a new session starts after 30 minutes without an event */
const SESSION_GAP = 30 * 60_000;

export interface DerivedMetrics {
  /** first lesson start (or first attempt) to the first passing test, per song; median minutes */
  timeToFirstPassMin: number | null;
  /** units mastered / units practised */
  masteryRate: number | null;
  songsCompleted: number;
  /** distinct calendar days with at least one attempt */
  practiceDays: number;
  /** days with practice that followed another practice day (came back) */
  repeatPracticeDays: number;
  /** average days between practice days */
  returnEveryDays: number | null;
  sessions: number;
  exportsStarted: number;
  exportsCompleted: number;
  /** songs exported more than once */
  repeatExports: number;
  /** median minutes from an export's start to its completion */
  timeToExportMin: number | null;
  recommendationsShown: number;
  recommendationsAccepted: number;
  /** total minutes of practice attempts */
  practiceMinutes: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** local calendar day (the learner's own day boundaries) */
const dayOf = (at: number, tzOffsetMin: number) => Math.floor((at - tzOffsetMin * 60_000) / DAY);

export function deriveMetrics(events: MetricEvent[], tzOffsetMin = new Date().getTimezoneOffset()): DerivedMetrics {
  const ev = [...events].sort((a, b) => a.at - b.at);
  const attempts = ev.filter((e): e is Extract<MetricEvent, { type: 'attempt_completed' }> => e.type === 'attempt_completed');

  const firstTouch = new Map<string, number>();
  const firstPass = new Map<string, number>();
  for (const e of ev) {
    const song = e.songId ?? '';
    if ((e.type === 'lesson_started' || e.type === 'step_started' || e.type === 'attempt_completed') && !firstTouch.has(song)) firstTouch.set(song, e.at);
    if (e.type === 'attempt_completed' && e.mode === 'test' && e.passed && !firstPass.has(song)) firstPass.set(song, e.at);
  }
  const ttfp = [...firstPass].map(([song, at]) => (at - (firstTouch.get(song) ?? at)) / 60_000);

  const practised = new Set(attempts.map((a) => `${a.songId}|${a.unit}`));
  const mastered = new Set(ev.filter((e) => e.type === 'segment_mastered').map((e) => `${e.songId}|${(e as { unit: string }).unit}`));

  const days = [...new Set(attempts.map((a) => dayOf(a.at, tzOffsetMin)))].sort((a, b) => a - b);
  const gaps = days.slice(1).map((d, i) => d - days[i]);

  let sessions = 0;
  let last = -Infinity;
  for (const e of ev) {
    if (e.at - last > SESSION_GAP) sessions++;
    last = e.at;
  }

  const starts = ev.filter((e): e is Extract<MetricEvent, { type: 'export_started' }> => e.type === 'export_started');
  const done = ev.filter((e): e is Extract<MetricEvent, { type: 'export_completed' }> => e.type === 'export_completed' && e.ok);
  const startAt = new Map(starts.map((s) => [s.job, s.at]));
  const perSong = new Map<string, number>();
  for (const s of starts) perSong.set(s.songId ?? '', (perSong.get(s.songId ?? '') ?? 0) + 1);

  return {
    timeToFirstPassMin: median(ttfp),
    masteryRate: practised.size ? [...practised].filter((u) => mastered.has(u)).length / practised.size : null,
    songsCompleted: new Set(ev.filter((e) => e.type === 'song_completed').map((e) => e.songId)).size,
    practiceDays: days.length,
    repeatPracticeDays: Math.max(0, days.length - 1),
    returnEveryDays: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
    sessions,
    exportsStarted: starts.length,
    exportsCompleted: done.length,
    repeatExports: [...perSong.values()].filter((n) => n > 1).length,
    timeToExportMin: median(done.filter((d) => startAt.has(d.job)).map((d) => (d.at - startAt.get(d.job)!) / 60_000)),
    recommendationsShown: ev.filter((e) => e.type === 'recommendation_shown').length,
    recommendationsAccepted: ev.filter((e) => e.type === 'recommendation_accepted' && e.accepted).length,
    practiceMinutes: attempts.reduce((a, e) => a + e.durationSec, 0) / 60,
  };
}
