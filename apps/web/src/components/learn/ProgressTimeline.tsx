'use client';

import type { TimelineNote } from '@keysutra/timeline-schema';
import type { SheetNoteState } from './SheetStrip';

interface Props {
  notes: TimelineNote[];
  time: number;
  stateOf: (note: TimelineNote) => SheetNoteState;
  wrongPresses?: { time: number }[];
}

/**
 * The run timeline: one tick per expected note across the section, coloured as it is played
 * (green right, amber early/late, red missed), red marks for wrong keys, and a moving playhead.
 */
export default function ProgressTimeline({ notes, time, stateOf, wrongPresses = [] }: Props) {
  if (!notes.length) return null;
  const t0 = notes[0].start - 0.3;
  const t1 = Math.max(...notes.map((n) => n.end)) + 0.2;
  const pct = (t: number) => `${Math.min(100, Math.max(0, ((t - t0) / (t1 - t0)) * 100))}%`;
  return (
    <div className="run-timeline" aria-label="Progress through the section">
      <div className="rt-fill" style={{ width: pct(time) }} />
      {notes.map((n) => (
        <i key={n.id} className={`rt-note ${stateOf(n)}`} style={{ left: pct(n.start) }} title={`${n.pitch}`} />
      ))}
      {wrongPresses.map((w, i) => (
        <b key={i} className="rt-wrong" style={{ left: pct(w.time) }} />
      ))}
      <span className="rt-head" style={{ left: pct(time) }} />
    </div>
  );
}
