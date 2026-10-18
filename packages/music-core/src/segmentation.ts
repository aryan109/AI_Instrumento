/**
 * Canonical-timeline (v2, ticks) segments. The grouping itself is the shared `planSections` algorithm.
 */

import type { CanonicalNote, Segment } from '@keysutra/timeline-schema';
import { TempoMapCore } from './tempo-map';
import { planSections } from './sections';

export interface SegmentationConfig {
  /** groups with fewer notes are merged into a neighbour */
  minNotes: number;
  /** longer groups are split at their widest rest */
  maxNotes: number;
  /** groups longer than this many bars are split */
  maxBars: number;
  /** a rest of at least this many beats starts a new phrase */
  minRestBeats: number;
}

/** matches the 'medium' section size used by the Learn page */
export const DEFAULT_SEGMENTATION_CONFIG: SegmentationConfig = { minNotes: 6, maxNotes: 16, maxBars: 4, minRestBeats: 0.9 };

export function segmentNotes(
  notes: CanonicalNote[],
  tempoMap: TempoMapCore,
  totalTicks: number,
  config: SegmentationConfig = DEFAULT_SEGMENTATION_CONFIG,
): Segment[] {
  if (notes.length === 0) return [];
  // bar length at the first note's time signature (only used to size the span limit)
  const sig = tempoMap.timeSignatures[0] || { numerator: 4, denominator: 4 };
  const barTicks = tempoMap.tpb * sig.numerator * (4 / sig.denominator);
  const items = notes.map((n) => ({ id: n.noteId, start: n.startTick, end: n.endTick, note: n }));
  const groups = planSections(items, {
    minNotes: config.minNotes,
    maxNotes: config.maxNotes,
    maxSpan: config.maxBars * barTicks,
    restGap: config.minRestBeats * tempoMap.tpb,
  });
  const segments: Segment[] = groups.map((g, i) => {
    const startTick = g[0].start;
    const nextStart = i < groups.length - 1 ? groups[i + 1][0].start : Math.max(totalTicks, ...g.map((x) => x.end));
    const lastEnd = Math.max(...g.map((x) => x.end));
    return {
      id: `seg-${i}`, // re-labelled by compactSegments
      index: i,
      name: '',
      startTick,
      endTick: nextStart,
      startBar: tempoMap.tickToBarBeat(startTick).bar,
      endBar: tempoMap.tickToBarBeat(Math.max(startTick, lastEnd - 1)).bar,
      noteCount: g.length,
      isCritical: false,
      provenance: 'generated' as const,
    };
  });
  return compactSegments(segments);
}

/**
 * Fold note-less segments into a neighbour so a learner never gets an empty practice segment
 * (e.g. a silent lead-in): a leading empty run joins the first segment with notes, any later empty
 * segment joins the previous one. Then re-index and re-letter (KI-003a).
 */
export function compactSegments(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  let pendingStart: Segment | null = null; // leading empties waiting for the first real segment
  for (const s of segments) {
    if (s.noteCount === 0) {
      if (out.length > 0) {
        const prev = out[out.length - 1];
        out[out.length - 1] = { ...prev, endTick: s.endTick, endBar: s.endBar };
      } else if (!pendingStart) {
        pendingStart = s;
      }
      continue;
    }
    out.push(pendingStart ? { ...s, startTick: pendingStart.startTick, startBar: pendingStart.startBar } : s);
    pendingStart = null;
  }
  return out.map((s, i) => {
    const letter = String.fromCharCode(65 + (i % 26));
    return { ...s, id: `seg-${i}`, index: i, name: `Segment ${letter}${i >= 26 ? Math.floor(i / 26) : ''}` };
  });
}

/** Split an existing segment at a specified tick */
export function splitSegment(segments: Segment[], targetSegmentIndex: number, splitTick: number): Segment[] {
  const target = segments.find((s) => s.index === targetSegmentIndex);
  if (!target || splitTick <= target.startTick || splitTick >= target.endTick) {
    return segments;
  }

  const result: Segment[] = [];
  let idx = 0;
  for (const s of segments) {
    if (s.index === targetSegmentIndex) {
      result.push({
        ...s,
        id: `${s.id}-a`,
        index: idx++,
        name: `${s.name}a`,
        endTick: splitTick,
        provenance: 'userEdit',
      });
      result.push({
        ...s,
        id: `${s.id}-b`,
        index: idx++,
        name: `${s.name}b`,
        startTick: splitTick,
        provenance: 'userEdit',
      });
    } else {
      result.push({ ...s, index: idx++ });
    }
  }
  return result;
}

/** Merge two adjacent segments */
export function mergeSegments(segments: Segment[], firstIndex: number): Segment[] {
  const first = segments.find((s) => s.index === firstIndex);
  const second = segments.find((s) => s.index === firstIndex + 1);
  if (!first || !second) return segments;

  const merged: Segment = {
    id: `${first.id}-merged`,
    index: first.index,
    name: `${first.name} + ${second.name}`,
    startTick: first.startTick,
    endTick: second.endTick,
    startBar: first.startBar,
    endBar: second.endBar,
    noteCount: first.noteCount + second.noteCount,
    isCritical: first.isCritical || second.isCritical,
    provenance: 'userEdit',
  };

  const result: Segment[] = [];
  let idx = 0;
  for (const s of segments) {
    if (s.index === firstIndex) {
      result.push({ ...merged, index: idx++ });
    } else if (s.index === firstIndex + 1) {
      continue;
    } else {
      result.push({ ...s, index: idx++ });
    }
  }
  return result;
}
