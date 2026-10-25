'use client';

import type { TimelineNote } from '@keysutra/timeline-schema';

export type SheetNoteState = 'upcoming' | 'current' | 'correct' | 'close' | 'missed';

/** symbols for judged notes, shown with the colour so meaning never depends on colour alone (R7) */
export const MARK: Partial<Record<SheetNoteState, string>> = { correct: '✓', close: '≈', missed: '○' };

interface Props {
  notes: TimelineNote[];
  /** song time of the cursor */
  time: number;
  /** pitch class of the tonic, picks ♭ or ♯ spellings */
  tonicPc: number;
  stateOf: (note: TimelineNote) => SheetNoteState;
  wrongPresses?: { time: number; pitch: number }[];
  showNames: boolean;
}

const W = 860;
const GAP = 10; // staff line spacing
const FLAT_KEYS = new Set([5, 10, 3, 8, 1, 6]); // F B♭ E♭ A♭ D♭ G♭
const SHARP_SPELL: [number, '' | '♯'][] = [[0, ''], [0, '♯'], [1, ''], [1, '♯'], [2, ''], [3, ''], [3, '♯'], [4, ''], [4, '♯'], [5, ''], [5, '♯'], [6, '']];
const FLAT_SPELL: [number, '' | '♭'][] = [[0, ''], [1, '♭'], [1, ''], [2, '♭'], [2, ''], [3, ''], [4, '♭'], [4, ''], [5, '♭'], [5, ''], [6, '♭'], [6, '']];
const LETTERS = 'CDEFGAB';

function spell(pitch: number, flats: boolean) {
  const [letter, acc] = (flats ? FLAT_SPELL : SHARP_SPELL)[pitch % 12];
  const octave = Math.floor(pitch / 12) - 1;
  return { step: octave * 7 + letter, acc, name: `${LETTERS[letter]}${acc}${octave}` };
}

const COLORS: Record<SheetNoteState, string> = {
  upcoming: '#c9d1f5',
  current: '#59d8ff',
  correct: '#4ade80',
  close: '#fbbf24',
  missed: '#ff5c7a',
};

/**
 * "Guided sheet music": the section on a staff (treble, bass or grand staff), notes spaced by time
 * (proportional notation, with a duration line) and a cursor that follows the music.
 */
export default function SheetStrip({ notes, time, tonicPc, stateOf, wrongPresses = [], showNames }: Props) {
  if (!notes.length) return null;
  const flats = FLAT_KEYS.has(tonicPc);
  const pitches = notes.map((n) => n.pitch);
  const lo = Math.min(...pitches);
  const hi = Math.max(...pitches);
  const treble = hi >= 60 || lo >= 55;
  const bass = lo < 57;
  const grand = treble && bass && hi > 64;
  const useTreble = grand || lo >= 55;

  // vertical layout (steps: E4 = 30 is the treble bottom line, G2 = 18 the bass bottom line)
  const top = 34;
  const trebleBottomY = top + GAP * 4;
  const bassBottomY = grand ? trebleBottomY + GAP * 6 + GAP * 4 : top + GAP * 4;
  const H = (grand ? bassBottomY : trebleBottomY) + (showNames ? 46 : 30);
  const yOf = (step: number, onTreble: boolean) => (onTreble ? trebleBottomY - (step - 30) * (GAP / 2) : bassBottomY - (step - 18) * (GAP / 2));
  const onTrebleFor = (step: number) => (grand ? step >= 28 : useTreble);

  const t0 = notes[0].start - 0.3;
  const t1 = Math.max(...notes.map((n) => n.end)) + 0.2;
  const x0 = 70;
  const xOf = (t: number) => x0 + ((t - t0) / (t1 - t0)) * (W - x0 - 20);

  const staffLines = (bottom: number) => [0, 1, 2, 3, 4].map((i) => <line key={`${bottom}-${i}`} x1={20} x2={W - 10} y1={bottom - i * GAP} y2={bottom - i * GAP} className="staff-line" />);

  return (
    <svg className="sheet" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sheet music for this section">
      {(grand || useTreble) && staffLines(trebleBottomY)}
      {(grand || !useTreble) && staffLines(bassBottomY)}
      {(grand || useTreble) && <text x={26} y={trebleBottomY - GAP * 0.4} className="clef">𝄞</text>}
      {(grand || !useTreble) && <text x={26} y={bassBottomY - GAP * 2.6} className="clef bass">𝄢</text>}

      {notes.map((n) => {
        const s = spell(n.pitch, flats);
        const onT = onTrebleFor(s.step);
        const y = yOf(s.step, onT);
        const x = xOf(n.start);
        const state = stateOf(n);
        const color = COLORS[state];
        // ledger lines outside the staff
        const ledgers: number[] = [];
        const [lowLine, highLine] = onT ? [30, 38] : [18, 26];
        for (let st = lowLine - 2; st >= s.step; st -= 2) ledgers.push(st);
        for (let st = highLine + 2; st <= s.step; st += 2) ledgers.push(st);
        return (
          <g key={n.id} className={`sheet-note ${state}`}>
            <line x1={x + 6} x2={Math.max(x + 8, xOf(n.end))} y1={y} y2={y} stroke={color} strokeOpacity={0.35} strokeWidth={3} strokeLinecap="round" />
            {ledgers.map((st) => (
              <line key={st} x1={x - 10} x2={x + 10} y1={yOf(st, onT)} y2={yOf(st, onT)} className="staff-line" />
            ))}
            {s.acc && (
              <text x={x - 15} y={y + 4} className="acc" fill={color}>
                {s.acc}
              </text>
            )}
            <ellipse cx={x} cy={y} rx={6.2} ry={4.6} transform={`rotate(-20 ${x} ${y})`} fill={state === 'missed' ? 'none' : color} stroke={color} strokeWidth={state === 'missed' ? 1.6 : 0} className={state === 'current' ? 'glow' : ''} />
            {MARK[state] && (
              <text x={x} y={top - 6} className="sheet-mark" fill={color} textAnchor="middle">
                {MARK[state]}
              </text>
            )}
            {showNames && (
              <text x={x} y={H - 12} className="sheet-name" fill={color}>
                {s.name.replace(/\d+$/, '')}
              </text>
            )}
          </g>
        );
      })}

      {wrongPresses.map((w, i) => {
        const s = spell(w.pitch, flats);
        const onT = onTrebleFor(s.step);
        const x = xOf(w.time);
        const y = yOf(s.step, onT);
        return (
          <g key={`w${i}`} className="sheet-wrong">
            <line x1={x - 5} y1={y - 5} x2={x + 5} y2={y + 5} />
            <line x1={x - 5} y1={y + 5} x2={x + 5} y2={y - 5} />
          </g>
        );
      })}

      <line x1={Math.max(x0 - 30, xOf(time))} x2={Math.max(x0 - 30, xOf(time))} y1={top - 18} y2={(grand ? bassBottomY : trebleBottomY) + 14} className="sheet-cursor" />
    </svg>
  );
}
