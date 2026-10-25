'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ARRANGE_STYLES,
  RANGES,
  applyReview,
  arrange,
  exportArrangement,
  scaleVelocity,
  transposePart,
  type AnalysisReview,
  type ArrangeStyle,
  type GeneratedPart,
  type PartKind,
  type SongAnalysis,
} from '@keysutra/music-core';
import type { Timeline } from '@keysutra/timeline-schema';
import { openLibraryStore } from '@keysutra/storage';
import { importMidi } from '../learn/songs';

const PITCH = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const nameOf = (p: number) => `${PITCH[p % 12]}${Math.floor(p / 12) - 1}`;

interface Props {
  analysis: SongAnalysis | null;
  review: AnalysisReview | null;
  /** the song's original (lead) timeline: its melody and tempo map go into the MIDI file */
  timeline: Timeline;
  title: string;
}

/**
 * Arrangement suggestions (C6.3): guitar / keys / bass / drums parts from the (reviewed) chords
 * and sections, in a chosen style. Clearly suggestions: edit them, then download a multi-track
 * MIDI file or keep the result as a new song in the library.
 */
export default function ArrangePanel({ analysis, review, timeline, title }: Props) {
  const [style, setStyle] = useState<ArrangeStyle>('pop');
  const [seed, setSeed] = useState(1);
  const [parts, setParts] = useState<GeneratedPart[] | null>(null);
  const [melody, setMelody] = useState(true);
  const [saved, setSaved] = useState<{ id: string; title: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!analysis)
    return (
      <section className="analysis arrange" aria-label="Arrangement suggestions" data-testid="arrange-panel">
        <h3>Arrangement suggestions</h3>
        <p className="hint">Analyse the song first (above): the parts are built from its chords and sections.</p>
      </section>
    );

  const reviewed = applyReview(analysis, review ?? undefined);
  const chords = reviewed.chords.map((c) => ({ bar: c.bar, chord: c.value }));
  const usable = chords.filter((c) => c.chord).length;

  const generate = (s = style, sd = seed) => {
    setError(null);
    setSaved(null);
    setParts(arrange({ bars: chords, meter: [analysis.meter.numerator, analysis.meter.denominator], sections: reviewed.sections.value ?? undefined, style: s, seed: sd }));
  };
  const edit = (id: string, f: (p: GeneratedPart) => GeneratedPart) => setParts((ps) => ps?.map((p) => (p.id === id ? f(p) : p)) ?? null);
  const bytes = () => new Uint8Array(exportArrangement(timeline, parts ?? [], { includeMelody: melody })) as Uint8Array<ArrayBuffer>;
  const fileName = `${title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'song'}_${style}_arrangement.mid`;

  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes()], { type: 'audio/midi' }));
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const keep = async () => {
    try {
      const song = await importMidi(new File([bytes()], fileName, { type: 'audio/midi' }), openLibraryStore());
      setSaved({ id: song.id, title: song.title });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="analysis arrange" aria-label="Arrangement suggestions" data-testid="arrange-panel">
      <header className="analysis-head">
        <h3>Arrangement suggestions</h3>
        <span className="hint">
          From {usable} bars of chords{reviewed.sections.source === 'user' ? ' and your sections' : ''}. Suggestions to start from, not the arrangement.
        </span>
      </header>
      <div className="an-row">
        <label className="row">
          Style
          <select value={style} onChange={(e) => setStyle(e.target.value as ArrangeStyle)} aria-label="Arrangement style">
            {(Object.keys(ARRANGE_STYLES) as ArrangeStyle[]).map((s) => (
              <option key={s} value={s}>
                {ARRANGE_STYLES[s].label} — {ARRANGE_STYLES[s].bpmHint}
              </option>
            ))}
          </select>
        </label>
        <button className="primary" onClick={() => generate()} disabled={!usable} data-testid="arrange-generate">
          {parts ? 'Generate again' : 'Generate parts'}
        </button>
        {parts && (
          <button
            className="ghost"
            onClick={() => {
              const next = seed + 1;
              setSeed(next);
              generate(style, next);
            }}
            title="Same style, a different feel (velocities, picking)"
          >
            Another take
          </button>
        )}
      </div>
      {!usable && <p className="hint">No chords to build on: accept or type chords in the analysis above.</p>}
      {error && <p className="hint error">{error}</p>}

      {parts && (
        <>
          <ul className="an-list arrange-parts" data-testid="arrange-parts">
            {parts.map((p) => {
              const ps = p.notes.map((n) => n.pitch);
              const range = p.kind === 'drums' ? 'GM drums' : `${nameOf(Math.min(...ps))}–${nameOf(Math.max(...ps))} (fits ${nameOf(RANGES[p.kind as Exclude<PartKind, 'drums'>][0])}–${nameOf(RANGES[p.kind as Exclude<PartKind, 'drums'>][1])})`;
              return (
                <li key={p.id}>
                  <span className="an-value">{p.name}</span>
                  <span className="conf">
                    {p.notes.length} notes · {range} · loudness {Math.round(p.notes.reduce((a, n) => a + n.velocity, 0) / Math.max(1, p.notes.length))}
                  </span>
                  {p.kind !== 'drums' && (
                    <>
                      <button className="link" onClick={() => edit(p.id, (x) => transposePart(x, -12))} disabled={transposePart(p, -12) === p} title={transposePart(p, -12) === p ? 'An octave lower would leave the instrument’s range' : undefined}>
                        octave ↓
                      </button>
                      <button className="link" onClick={() => edit(p.id, (x) => transposePart(x, 12))} disabled={transposePart(p, 12) === p} title={transposePart(p, 12) === p ? 'An octave higher would leave the instrument’s range' : undefined}>
                        octave ↑
                      </button>
                    </>
                  )}
                  <button className="link" onClick={() => edit(p.id, (x) => scaleVelocity(x, 0.8))}>
                    softer
                  </button>
                  <button className="link" onClick={() => edit(p.id, (x) => scaleVelocity(x, 1.2))}>
                    louder
                  </button>
                  <button className="link" onClick={() => setParts((xs) => xs?.filter((x) => x.id !== p.id) ?? null)}>
                    remove
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="an-row">
            <label className="check">
              <input type="checkbox" checked={melody} onChange={(e) => setMelody(e.target.checked)} /> include the melody
            </label>
            <button className="ghost" onClick={download} disabled={!parts.length} data-testid="arrange-download">
              Download MIDI
            </button>
            <button className="ghost" onClick={() => void keep()} disabled={!parts.length} data-testid="arrange-keep">
              Keep as a new song
            </button>
            {saved && (
              <span className="hint" data-testid="arrange-saved">
                Saved “{saved.title}” —{' '}
                <Link href={`/learn?song=${encodeURIComponent(saved.id)}`}>learn it</Link>
              </span>
            )}
          </div>
        </>
      )}
    </section>
  );
}
