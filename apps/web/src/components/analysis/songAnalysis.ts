/**
 * Song analysis on the client (plan P5.3): ask the analyzer for it (an async job), keep the result
 * on this device, and derive what the rest of the app follows from the learner's review:
 * practice sections ("song form") and Performance Mode drops.
 */
import type { Timeline } from '@keysutra/timeline-schema';
import type { LibraryStore } from '@keysutra/storage';
import { applyReview, sectionStartTimes, type AnalysisReview, type SongAnalysis } from '@keysutra/music-core';
import { dropSchedule, BUILD_BEATS } from '@keysutra/engine';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function analysisEndpoint(songId: string, library: LibraryStore): Promise<string> {
  if (songId.startsWith('example:')) return `/api/analyzer/examples/${encodeURIComponent(songId.slice('example:'.length))}/analysis`;
  const saved = await library.getSong(songId);
  if (!saved?.bytes) throw new Error('The original file of this song is not on this device, so it cannot be analysed.');
  // the analyzer addresses uploads by content hash; posting the same bytes again is a no-op there
  const body = new FormData();
  body.append('file', new Blob([saved.bytes]), saved.sourceName);
  const r = await fetch('/api/analyzer/scores?selection=lead', { method: 'POST', body });
  if (!r.ok) throw new Error('The analyzer could not read this file.');
  const { id } = (await r.json()) as { id: string };
  return `/api/analyzer/scores/${id}/analysis`;
}

export type Grid = 'file' | 'estimate';

/**
 * Which bar grid to analyse on: a take recorded on /perform is written at a placeholder 120 BPM, so
 * its beats, metre and bar 1 are found from the playing; an imported file keeps its own tempo map.
 */
export async function defaultGrid(songId: string, library: LibraryStore): Promise<Grid> {
  if (songId.startsWith('example:')) return 'file';
  const saved = await library.getSong(songId).catch(() => undefined);
  return saved?.provenance === 'userPerformance' ? 'estimate' : 'file';
}

/** run (or fetch the cached) analysis; falls back to the copy on this device when the analyzer is offline */
export async function requestAnalysis(songId: string, library: LibraryStore, opts: { force?: boolean; timeoutMs?: number; grid?: Grid } = {}): Promise<SongAnalysis> {
  try {
    const url = await analysisEndpoint(songId, library);
    const grid = opts.grid ?? (await defaultGrid(songId, library));
    const q = new URLSearchParams({ grid });
    if (opts.force) q.set('force', 'true');
    const start = await fetch(`${url}?${q}`, { method: 'POST' });
    if (!start.ok) throw new Error(`analyzer: ${start.status}`);
    let job = (await start.json()) as { id: string; status: string; result?: SongAnalysis; error?: string };
    const until = Date.now() + (opts.timeoutMs ?? 60_000);
    while (job.status !== 'done' || !job.result) {
      if (job.status === 'error') throw new Error(job.error ?? 'analysis failed');
      if (Date.now() > until) throw new Error('The analysis is taking too long. Try again.');
      await sleep(250);
      const r = await fetch(`/api/analyzer/analysis/jobs/${job.id}`);
      if (!r.ok) throw new Error(`analyzer: ${r.status}`);
      job = await r.json();
    }
    await library.setAnalysis(songId, job.result);
    return job.result;
  } catch (e) {
    const cached = await library.getAnalysis<SongAnalysis>(songId);
    if (cached) return cached;
    throw e instanceof TypeError ? new Error('The analyzer is not running (port 8000). Start it with npm run dev.') : e;
  }
}

export interface FormSection {
  /** song seconds (original tempo) */
  start: number;
  startBar: number;
  label: string;
}

/** the reviewed song sections as start times — only once the learner has accepted or edited them */
export function reviewedForm(analysis?: SongAnalysis | null, review?: AnalysisReview | null): FormSection[] | undefined {
  if (!analysis || !review?.sections || review.sections.status === 'rejected') return undefined;
  const secs = applyReview(analysis, review).sections.value ?? [];
  const starts = sectionStartTimes(analysis, secs);
  if (starts.length !== secs.length || secs.length < 2) return undefined;
  return secs.map((s, i) => ({ start: starts[i], startBar: s.startBar, label: s.label }));
}

/**
 * Song sections in a (possibly re-timed, e.g. steady-tempo) lesson timeline: bar numbers are shared
 * between the analysis and the timeline's beat grid, so each section starts on its bar's downbeat.
 */
export function formIn(timeline: Timeline, form: FormSection[]): { start: number; label: string }[] {
  return form.map((f) => ({ start: timeline.beats.find((b) => b.bar === f.startBar && b.beat === 1)?.t ?? f.start, label: f.label }));
}

/**
 * Drop points for Performance Mode: the learner's markers win; else the reviewed song sections;
 * else undefined (the engine places its automatic drop).
 */
export function effectiveDrops(timeline: Timeline, markers: number[], analysis?: SongAnalysis | null, review?: AnalysisReview | null): number[] | undefined {
  if (markers.length) return markers;
  const form = reviewedForm(analysis, review);
  if (!form) return undefined;
  return dropSchedule(timeline, undefined, BUILD_BEATS, form.map((f) => f.start)).map((d) => d.t);
}
