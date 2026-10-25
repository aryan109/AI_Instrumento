'use client';

import { DRUM_COLORS, DRUM_SHORT, KIT_ORDER, type DrumLane } from '@keysutra/engine';
import { LANE_NOTE } from '@keysutra/music-core';

/** on-screen drum pads (for a mouse, a touch screen, or when no e-kit is connected) */
export default function DrumPads({ lanes, held, onHit, onRelease }: { lanes: DrumLane[]; held: Set<number>; onHit: (pitch: number) => void; onRelease: (pitch: number) => void }) {
  const show = KIT_ORDER.filter((l) => lanes.includes(l));
  return (
    <div className="drum-pads" role="group" aria-label="Drum pads">
      {show.map((l) => {
        const p = LANE_NOTE[l];
        return (
          <button
            key={l}
            className={`drum-pad${held.has(p) ? ' on' : ''}`}
            style={{ borderColor: DRUM_COLORS[l] }}
            aria-label={`Hit ${DRUM_SHORT[l]}`}
            onPointerDown={(e) => {
              e.preventDefault();
              onHit(p);
            }}
            onPointerUp={() => onRelease(p)}
            onPointerLeave={() => held.has(p) && onRelease(p)}
          >
            {DRUM_SHORT[l]}
          </button>
        );
      })}
    </div>
  );
}
