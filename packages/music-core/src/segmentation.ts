/**
 * Musical Segmentation v1
 * Segments song passages for beginner cumulative practice following Master Doc §4.3:
 * 1. phrase boundaries
 * 2. rests >= threshold
 * 3. bar lines
 * 4. density/duration targets (2-4 bars default)
 */

import type { CanonicalNote, Segment } from '@keysutra/timeline-schema';
import { TempoMapCore } from './tempo-map';

export interface SegmentationConfig {
  targetBars: number; // default: 4 bars
  minBars: number; // default: 2 bars
  maxBars: number; // default: 6 bars
  minRestBeats: number; // default: 1.5 beats
}

export const DEFAULT_SEGMENTATION_CONFIG: SegmentationConfig = {
  targetBars: 4,
  minBars: 2,
  maxBars: 6,
  minRestBeats: 1.5,
};

export function segmentNotes(
  notes: CanonicalNote[],
  tempoMap: TempoMapCore,
  totalTicks: number,
  config: SegmentationConfig = DEFAULT_SEGMENTATION_CONFIG,
): Segment[] {
  if (notes.length === 0) return [];

  const sortedNotes = [...notes].sort((a, b) => a.startTick - b.startTick);
  const totalBarBeat = tempoMap.tickToBarBeat(totalTicks);
  const totalBars = Math.max(1, totalBarBeat.bar);

  const segments: Segment[] = [];
  let currentStartTick = 0;
  let currentStartBar = 1;
  let segIndex = 0;

  while (currentStartBar <= totalBars) {
    const idealEndBar = Math.min(totalBars, currentStartBar + config.targetBars);
    
    // Search for a natural rest boundary between minBars and maxBars
    let chosenBoundaryTick = -1;
    let chosenEndBar = idealEndBar;

    for (let bar = currentStartBar + config.minBars; bar <= Math.min(totalBars, currentStartBar + config.maxBars); bar++) {
      // Find candidate bar tick
      const sig = tempoMap.timeSignatures[0] || { numerator: 4, denominator: 4 };
      const barTicks = tempoMap.tpb * sig.numerator * (4 / sig.denominator);
      const candidateTick = (bar - 1) * barTicks;

      // Check if notes around candidateTick have a clean gap/rest
      const precedingNotes = sortedNotes.filter((n) => n.endTick <= candidateTick && n.startTick >= currentStartTick);
      const followingNotes = sortedNotes.filter((n) => n.startTick >= candidateTick);

      if (precedingNotes.length > 0 && followingNotes.length > 0) {
        const lastEnd = Math.max(...precedingNotes.map((n) => n.endTick));
        const nextStart = Math.min(...followingNotes.map((n) => n.startTick));
        const gapTicks = nextStart - lastEnd;
        const gapBeats = gapTicks / tempoMap.tpb;

        if (gapBeats >= config.minRestBeats) {
          chosenBoundaryTick = nextStart; // snap to next note onset
          chosenEndBar = bar;
          break;
        }
      }
    }

    if (chosenBoundaryTick === -1) {
      // Fallback: Snap to the nearest bar boundary
      const sig = tempoMap.timeSignatures[0] || { numerator: 4, denominator: 4 };
      const barTicks = tempoMap.tpb * sig.numerator * (4 / sig.denominator);
      chosenBoundaryTick = (chosenEndBar - 1) * barTicks;
    }

    // Ensure forward progress
    if (chosenBoundaryTick <= currentStartTick) {
      const sig = tempoMap.timeSignatures[0] || { numerator: 4, denominator: 4 };
      const barTicks = tempoMap.tpb * sig.numerator * (4 / sig.denominator);
      chosenBoundaryTick = currentStartTick + config.targetBars * barTicks;
      chosenEndBar = currentStartBar + config.targetBars;
    }

    const segNotes = sortedNotes.filter((n) => n.startTick >= currentStartTick && n.startTick < chosenBoundaryTick);
    const letter = String.fromCharCode(65 + (segIndex % 26));
    const label = `Segment ${letter}${segIndex >= 26 ? Math.floor(segIndex / 26) : ''}`;

    segments.push({
      id: `seg-${segIndex}`,
      index: segIndex,
      name: label,
      startTick: currentStartTick,
      endTick: chosenBoundaryTick,
      startBar: currentStartBar,
      endBar: chosenEndBar,
      noteCount: segNotes.length,
      isCritical: false,
      provenance: 'generated',
    });

    currentStartTick = chosenBoundaryTick;
    currentStartBar = chosenEndBar;
    segIndex++;

    if (currentStartTick >= totalTicks) break;
  }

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
