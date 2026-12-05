import React, { useCallback, useRef } from 'react';

export type KeyHighlightState = 'expected' | 'correct' | 'wrong' | 'hint';

export interface VirtualPianoProps {
  pitchMin?: number; // default: 48 (C3)
  pitchMax?: number; // default: 72 (C5)
  activePitches?: Set<number>;
  highlightedPitches?: Map<number, KeyHighlightState>;
  labelMode?: 'western' | 'sargam' | 'none';
  /** pitch class of the song's tonic; sargam labels are relative to it (Sa = tonic). Default C. */
  tonicPc?: number;
  onNoteOn?: (pitch: number, velocity: number) => void;
  onNoteOff?: (pitch: number) => void;
}

const PITCH_NAMES_WESTERN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const PITCH_NAMES_SARGAM = ['Sa', 're', 'Re', 'ga', 'Ga', 'ma', 'Ma', 'Pa', 'dha', 'Dha', 'ni', 'Ni'];
const BLACK_KEY_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

export const VirtualPiano: React.FC<VirtualPianoProps> = ({
  pitchMin = 48,
  pitchMax = 72,
  activePitches = new Set(),
  highlightedPitches = new Map(),
  labelMode = 'western',
  tonicPc = 0,
  onNoteOn,
  onNoteOff,
}) => {
  const activePointers = useRef<Map<number, number>>(new Map()); // pointerId -> pitch

  const handlePointerDown = useCallback(
    (e: React.PointerEvent, pitch: number) => {
      e.preventDefault();
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      activePointers.current.set(e.pointerId, pitch);
      onNoteOn?.(pitch, 100);
    },
    [onNoteOn],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const pitch = activePointers.current.get(e.pointerId);
      if (pitch !== undefined) {
        activePointers.current.delete(e.pointerId);
        onNoteOff?.(pitch);
      }
    },
    [onNoteOff],
  );

  // Generate piano keys
  const whiteKeys: number[] = [];
  for (let p = pitchMin; p <= pitchMax; p++) {
    if (!BLACK_KEY_PITCH_CLASSES.has(p % 12)) {
      whiteKeys.push(p);
    }
  }

  const getKeyLabel = (pitch: number): string => {
    if (labelMode === 'none') return '';
    const pc = pitch % 12;
    const oct = Math.floor(pitch / 12) - 1;
    if (labelMode === 'sargam') {
      return PITCH_NAMES_SARGAM[(pc - tonicPc + 12) % 12];
    }
    return `${PITCH_NAMES_WESTERN[pc]}${oct}`;
  };

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        width: '100%',
        height: '140px',
        backgroundColor: '#050507',
        padding: '8px 12px',
        borderRadius: '8px',
        userSelect: 'none',
        touchAction: 'none',
        boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
      }}
    >
      {/* White Keys */}
      <div style={{ display: 'flex', width: '100%', height: '100%', position: 'relative' }}>
        {whiteKeys.map((pitch) => {
          const isActive = activePitches.has(pitch);
          const highlight = highlightedPitches.get(pitch);
          let bg = isActive ? '#cd9753' : '#f6e7cf';
          if (highlight === 'expected') bg = '#1c8fbe';
          if (highlight === 'correct') bg = '#2fb97c';
          if (highlight === 'wrong') bg = '#e25563';
          if (highlight === 'hint') bg = '#eb892d';

          return (
            <div
              key={pitch}
              onPointerDown={(e) => handlePointerDown(e, pitch)}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{
                flex: 1,
                backgroundColor: bg,
                margin: '0 1px',
                borderRadius: '0 0 5px 5px',
                border: '1px solid #d8c8ac',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                paddingBottom: '8px',
                fontSize: '11px',
                fontWeight: 600,
                color: isActive || highlight ? '#000' : '#444',
                cursor: 'pointer',
                transition: 'background-color 0.05s',
              }}
            >
              {getKeyLabel(pitch)}
            </div>
          );
        })}

        {/* Black Keys */}
        {whiteKeys.map((wPitch, wIdx) => {
          const bPitch = wPitch + 1;
          if (!BLACK_KEY_PITCH_CLASSES.has(bPitch % 12) || bPitch > pitchMax) {
            return null;
          }

          const isActive = activePitches.has(bPitch);
          const highlight = highlightedPitches.get(bPitch);
          let bg = isActive ? '#eb892d' : '#141217';
          if (highlight === 'expected') bg = '#1c8fbe';
          if (highlight === 'correct') bg = '#2fb97c';
          if (highlight === 'wrong') bg = '#e25563';
          if (highlight === 'hint') bg = '#eb892d';

          const leftPercent = ((wIdx + 0.65) / whiteKeys.length) * 100;
          const widthPercent = (0.7 / whiteKeys.length) * 100;

          return (
            <div
              key={bPitch}
              onPointerDown={(e) => handlePointerDown(e, bPitch)}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{
                position: 'absolute',
                left: `${leftPercent}%`,
                width: `${widthPercent}%`,
                height: '62%',
                backgroundColor: bg,
                zIndex: 2,
                borderRadius: '0 0 4px 4px',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
                paddingBottom: '6px',
                fontSize: '9px',
                fontWeight: 600,
                color: '#fff',
                cursor: 'pointer',
                boxShadow: '0 4px 6px rgba(0,0,0,0.4)',
              }}
            >
              {labelMode !== 'none' && (labelMode === 'sargam' ? PITCH_NAMES_SARGAM[bPitch % 12] : '')}
            </div>
          );
        })}
      </div>
    </div>
  );
};
