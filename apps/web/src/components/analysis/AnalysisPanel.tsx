'use client';

import { useState } from 'react';
import {
  accept,
  applyReview,
  chordName,
  decisionCount,
  edit,
  emptyReview,
  keyName,
  mergeSectionWithNext,
  parseChordName,
  reject,
  relabelSection,
  revert,
  splitSectionAt,
  type AnalysisReview,
  type KeyValue,
  type Reviewed,
  type SectionValue,
  type SongAnalysis,
} from '@keysutra/music-core';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const KEYS: KeyValue[] = Array.from({ length: 24 }, (_, i) => ({ tonicPc: i % 12, mode: i < 12 ? 'major' : 'minor' }));
const keyId = (k: KeyValue) => `${k.tonicPc}-${k.mode}`;

function Status({ r }: { r: Reviewed<unknown> }) {
  if (r.status === 'pending') return <span className="conf" title="How sure the analysis is">{pct(r.confidence)} sure</span>;
  return (
    <span className={`decision decision-${r.status}`}>
      {r.status === 'accepted' ? 'accepted' : r.status === 'edited' ? 'your edit' : 'rejected'}
      {r.changedSinceReview ? ' · the new analysis differs' : ''}
    </span>
  );
}

interface Props {
  analysis: SongAnalysis | null;
  review: AnalysisReview | null;
  busy: boolean;
  error: string | null;
  songId: string;
  onAnalyse: (force: boolean) => void;
  onReview: (next: AnalysisReview | undefined) => void;
}

/**
 * Review the song analysis (plan P5.3): every value shows how sure the analysis is, and can be
 * accepted, edited, rejected or reverted. Decisions are stored next to (never inside) the analysis.
 */
export default function AnalysisPanel({ analysis, review, busy, error, songId, onAnalyse, onReview }: Props) {
  const [bar, setBar] = useState<number | null>(null);
  const [chordText, setChordText] = useState('');
  const [splitAt, setSplitAt] = useState('');

  if (!analysis)
    return (
      <section className="analysis" aria-label="Song analysis" data-testid="analysis-panel">
        <h3>Song analysis</h3>
        <p className="hint">Key, chords, sections, mood and possible raga influences — each with how sure it is. You can correct anything.</p>
        <button className="primary" onClick={() => onAnalyse(false)} disabled={busy} data-testid="analyse">
          {busy ? 'Analysing…' : 'Analyse this song'}
        </button>
        {error && <p className="hint error">{error}</p>}
      </section>
    );

  const rev = review ?? emptyReview(songId, analysis);
  const r = applyReview(analysis, rev);
  const set = (next: AnalysisReview) => onReview(decisionCount(next) ? next : undefined);
  const sections = r.sections.value ?? [];
  const editSections = (next: SectionValue[]) => set(edit(rev, { kind: 'sections' }, next));
  const selected = bar !== null ? r.chords.find((c) => c.bar === bar) : undefined;
  const selectedSrc = bar !== null ? analysis.chords.find((c) => c.bar === bar) : undefined;

  return (
    <section className="analysis" aria-label="Song analysis" data-testid="analysis-panel">
      <header className="analysis-head">
        <h3>Song analysis</h3>
        <span className="hint">
          {analysis.version} · {analysis.selection === 'lead' ? 'melody' : 'all parts'} · {decisionCount(review ?? undefined)} correction{decisionCount(review ?? undefined) === 1 ? '' : 's'}
        </span>
        <button className="ghost" onClick={() => onAnalyse(true)} disabled={busy} title="Run the analysis again. Your corrections are kept.">
          {busy ? 'Analysing…' : 'Re-analyse'}
        </button>
        {review && decisionCount(review) > 0 && (
          <button className="ghost" onClick={() => onReview(undefined)} data-testid="revert-all" title="Forget all corrections and show the analysis as it is">
            Revert all
          </button>
        )}
      </header>
      {error && <p className="hint error">{error}</p>}

      {/* key + meter */}
      <div className="an-row" data-testid="an-key">
        <b>Key</b>
        <span className="an-value">{r.key.value ? keyName(r.key.value) : '—'}</span>
        <Status r={r.key} />
        <select
          aria-label="Correct the key"
          value={r.key.value ? keyId(r.key.value) : ''}
          onChange={(e) => {
            const k = KEYS.find((x) => keyId(x) === e.target.value);
            if (k) set(edit(rev, { kind: 'key' }, k));
          }}
        >
          {KEYS.map((k) => (
            <option key={keyId(k)} value={keyId(k)}>
              {keyName(k)}
            </option>
          ))}
        </select>
        <Decide r={r.key} onAccept={() => set(accept(rev, { kind: 'key' }, r.key.analysis))} onReject={() => set(reject(rev, { kind: 'key' }))} onRevert={() => set(revert(rev, { kind: 'key' }))} />
      </div>
      {analysis.key.conflict && r.key.status === 'pending' && (
        <p className="hint" data-testid="key-conflict">
          {analysis.key.conflict.resolvedBy === 'fileKey' && analysis.key.conflict.accompaniment
            ? `The melody and the file's key signature say ${analysis.key.best.name}, but the accompaniment plays in ${analysis.key.conflict.accompaniment.name} — the file mixes keys. Chords show what is played.`
            : `The melody reads as ${analysis.key.conflict.lead.name}, the whole arrangement as ${analysis.key.best.name}. Pick the one you hear.`}
        </p>
      )}
      <div className="an-row">
        <b>Metre</b>
        <span className="an-value">
          {analysis.meter.numerator}/{analysis.meter.denominator}
        </span>
        <span className="conf">{analysis.meter.fromFile ? 'from the file' : 'assumed — the file has no time signature'}</span>
      </div>

      {/* sections */}
      <h4>
        Sections <Status r={r.sections} />
      </h4>
      <ol className="an-sections" data-testid="an-sections">
        {sections.map((s, i) => (
          <li key={`${s.startBar}-${s.label}`}>
            <input
              aria-label={`Label for section ${i + 1}`}
              defaultValue={s.label}
              onBlur={(e) => e.target.value.trim() !== s.label && editSections(relabelSection(sections, i, e.target.value))}
              size={6}
            />
            <span>
              bars {s.startBar}–{s.endBar}
            </span>
            {r.sections.status === 'pending' && analysis.sections[i] && <span className="conf">{pct(analysis.sections[i].confidence)} sure</span>}
            {i + 1 < sections.length && (
              <button className="link" onClick={() => editSections(mergeSectionWithNext(sections, i))} title="Merge with the next section">
                merge ↓
              </button>
            )}
          </li>
        ))}
      </ol>
      <div className="an-row">
        <label className="hint">
          Split at bar{' '}
          <input value={splitAt} onChange={(e) => setSplitAt(e.target.value)} inputMode="numeric" size={4} aria-label="Split at bar" />
        </label>
        <button
          className="ghost"
          onClick={() => {
            const b = Number(splitAt);
            if (Number.isInteger(b)) editSections(splitSectionAt(sections, b));
            setSplitAt('');
          }}
        >
          Split
        </button>
        <Decide r={r.sections} onAccept={() => set(accept(rev, { kind: 'sections' }, r.sections.analysis))} onReject={() => set(reject(rev, { kind: 'sections' }))} onRevert={() => set(revert(rev, { kind: 'sections' }))} />
      </div>
      <p className="hint">Accepted or edited sections become the song-form practice sections in Learn, and the Performance Mode drop lands where the big section starts.</p>

      {analysis.motifs && analysis.motifs.length > 0 && (
        <>
          <h4>Repeated figures</h4>
          <ul className="an-list" data-testid="an-motifs">
            {analysis.motifs.map((m, i) => (
              <li key={i}>
                <span className="an-value">{m.notes} notes</span>
                <span>at bars {m.occurrences.map((o) => o.bar).join(', ')}{m.transposed ? ' (at different pitches)' : ''}</span>
                <span className="conf">{pct(m.confidence)} sure</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {/* chords */}
      <h4>Chords by bar</h4>
      <div className="an-chords" data-testid="an-chords">
        {r.chords.map((c) => (
          <button
            key={c.bar}
            className={`chord-chip ${c.source === 'user' ? 'user' : ''} ${c.status === 'rejected' ? 'rejected' : ''} ${bar === c.bar ? 'on' : ''}`}
            style={{ opacity: c.source === 'user' || !c.value ? 1 : 0.45 + 0.55 * c.confidence }}
            onClick={() => (setBar(c.bar), setChordText(c.value ? chordName(c.value) : ''))}
            title={`Bar ${c.bar}${c.source === 'analysis' ? ` · ${pct(c.confidence)} sure` : ''}`}
          >
            <small>{c.bar}</small>
            {c.value ? chordName(c.value) : '–'}
          </button>
        ))}
      </div>
      {selected && (
        <div className="an-row an-chord-edit" data-testid="chord-editor">
          <b>Bar {selected.bar}</b>
          <input value={chordText} onChange={(e) => setChordText(e.target.value)} aria-label="Chord" size={6} />
          <button
            className="ghost"
            onClick={() => {
              const v = parseChordName(chordText);
              if (v) set(edit(rev, { kind: 'chord', bar: selected.bar }, v));
            }}
            disabled={!parseChordName(chordText)}
          >
            Save
          </button>
          {selectedSrc?.candidates.slice(0, 3).map((c) => (
            <button key={c.name} className="link" onClick={() => set(edit(rev, { kind: 'chord', bar: selected.bar }, { root: c.root, quality: c.quality }))}>
              {c.name}
            </button>
          ))}
          <Status r={selected} />
          <Decide
            r={selected}
            onAccept={() => set(accept(rev, { kind: 'chord', bar: selected.bar }, selected.analysis))}
            onReject={() => set(reject(rev, { kind: 'chord', bar: selected.bar }))}
            onRevert={() => set(revert(rev, { kind: 'chord', bar: selected.bar }))}
          />
        </div>
      )}

      {/* mood */}
      <h4>Mood (a guess from tempo, dynamics and key)</h4>
      <ul className="an-list" data-testid="an-mood">
        {r.mood.map((m) => (
          <li key={m.analysis ?? ''} className={m.status === 'rejected' ? 'rejected' : ''}>
            <span className="an-value">{m.analysis}</span>
            <Status r={m} />
            <small className="hint">{m.evidence}</small>
            <Decide r={m} onAccept={() => set(accept(rev, { kind: 'mood', tag: m.analysis! }, true))} onReject={() => set(reject(rev, { kind: 'mood', tag: m.analysis! }))} onRevert={() => set(revert(rev, { kind: 'mood', tag: m.analysis! }))} />
          </li>
        ))}
      </ul>

      {/* raga */}
      <h4>Possible raga influences</h4>
      <p className="hint" data-testid="raga-note">
        {r.raga.note}
      </p>
      <ul className="an-list" data-testid="an-raga">
        {r.raga.influences.map((g) => (
          <li key={g.raga}>
            <span className="an-value">{g.raga}</span>
            <span className="conf">
              Sa = {g.sa} · scale match {pct(g.scaleMatch)}
            </span>
          </li>
        ))}
      </ul>
      <div className="an-row">
        <Status r={r.raga} />
        <Decide r={r.raga} acceptLabel="This fits" onAccept={() => set(accept(rev, { kind: 'raga' }, r.raga.analysis))} onReject={() => set(reject(rev, { kind: 'raga' }))} onRevert={() => set(revert(rev, { kind: 'raga' }))} />
      </div>
    </section>
  );
}

function Decide({ r, onAccept, onReject, onRevert, acceptLabel = 'Accept' }: { r: Reviewed<unknown>; onAccept: () => void; onReject: () => void; onRevert: () => void; acceptLabel?: string }) {
  if (r.status !== 'pending')
    return (
      <button className="link" onClick={onRevert} title="Forget this decision and show the analysis again">
        Revert
      </button>
    );
  return (
    <span className="an-actions">
      <button className="link" onClick={onAccept} disabled={r.analysis === null}>
        {acceptLabel}
      </button>
      <button className="link" onClick={onReject}>
        Reject
      </button>
    </span>
  );
}
