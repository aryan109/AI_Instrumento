/**
 * Recording usage events (plan §14) — on this device only. Nothing here talks to the network:
 * events reach a server only through sync, and only if the learner turned sync on (X4/X7).
 * Opting out stops recording at once (and the Insights page can delete what was recorded).
 */
import { MetricEventSchema, type MetricEvent } from '@keysutra/learning-engine';
import { openLibraryStore, type LibraryStore } from '@keysutra/storage';

const KEY = 'keysutra.metrics';

type Draft = MetricEvent extends infer E ? (E extends MetricEvent ? Omit<E, 'id' | 'at'> : never) : never;

export interface Tracker {
  track(e: Draft, at?: number): Promise<boolean>;
}

/** the core, with its store and switch passed in (tests use a memory store and a fetch spy) */
export function createTracker(store: Pick<LibraryStore, 'addMetric'>, enabled: () => boolean, now = () => Date.now()): Tracker {
  let n = 0;
  return {
    async track(e, at = now()) {
      if (!enabled()) return false;
      const event = { ...e, id: `m-${at.toString(36)}-${(n++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at };
      const ok = MetricEventSchema.safeParse(event);
      if (!ok.success) return false; // never record anything outside the schema
      await store.addMetric(ok.data);
      return true;
    },
  };
}

export function metricsEnabled(): boolean {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as { enabled?: boolean }).enabled !== false;
  } catch {
    return true;
  }
}

export function setMetricsEnabled(enabled: boolean) {
  localStorage.setItem(KEY, JSON.stringify({ enabled }));
}

let shared: Tracker | null = null;
/** record an event (no-op when the learner opted out, or outside a browser) */
export function track(e: Draft): void {
  if (typeof window === 'undefined') return;
  shared ??= createTracker(openLibraryStore(), metricsEnabled);
  void shared.track(e).catch(() => undefined);
}
