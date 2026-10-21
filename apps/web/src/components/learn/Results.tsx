'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { buildSections, stageFor, recommend, type SectionSize, type LearnSection } from '@keysutra/learning-engine';
import { openLibraryStore, openResultsStore, type LearnResult, type Position } from '@keysutra/storage';
import { loadSong, type Song } from './songs';
import { STAGE_LABEL } from './CoachPanel';
import { exportLearningData, download } from './exportData';

const pct = (x?: number) => (x === undefined ? '–' : `${Math.round(x * 100)}%`);
const MODE_LABEL: Record<string, string> = { learn: 'Learn', practise: 'Practise', test: 'Test', rhythm: 'Rhythm' };

/** name a saved range key ("n<first>-<last>") in terms of the current sections */
function unitName(key: string, sections: LearnSection[]): string {
  const m = /^n(\d+)-(\d+)$/.exec(key);
  if (!m) return 'Older attempt';
  const first = Number(m[1]);
  const last = Number(m[2]);
  const a = sections.findIndex((s) => s.noteIds.includes(first));
  const b = sections.findIndex((s) => s.noteIds.includes(last));
  if (a < 0 || b < 0) return 'Part of the song';
  return a === b ? `Section ${a + 1}` : `Sections ${a + 1}–${b + 1}`;
}

function Histogram({ offsets }: { offsets: number[] }) {
  const bins = Array.from({ length: 21 }, (_, i) => -200 + i * 20); // -200 … +200 ms
  const counts = bins.map((b) => offsets.filter((o) => o >= b - 10 && o < b + 10).length);
  const max = Math.max(1, ...counts);
  const W = 420;
  const H = 120;
  const bw = W / bins.length;
  return (
    <svg className="histogram" viewBox={`0 0 ${W} ${H + 18}`} role="img" aria-label="Timing histogram">
      {counts.map((c, i) => (
        <rect key={i} x={i * bw + 1} y={H - (c / max) * H} width={bw - 2} height={(c / max) * H} className={bins[i] === 0 ? 'bar-center' : bins[i] < 0 ? 'bar-early' : 'bar-late'} />
      ))}
      <line x1={W / 2} x2={W / 2} y1={0} y2={H} className="axis" />
      <text x={4} y={H + 14}>−200 ms early</text>
      <text x={W / 2} y={H + 14} textAnchor="middle">
        on time
      </text>
      <text x={W - 4} y={H + 14} textAnchor="end">
        +200 ms late
      </text>
    </svg>
  );
}

function HistoryChart({ tests }: { tests: LearnResult[] }) {
  if (tests.length < 2) return <p className="hint">The chart appears after two tests.</p>;
  const W = 420;
  const H = 110;
  const pts = (f: (r: LearnResult) => number | undefined) =>
    tests.map((r, i) => `${(i / (tests.length - 1)) * W},${H - (f(r) ?? 0) * H}`).join(' ');
  return (
    <svg className="history-chart" viewBox={`0 0 ${W} ${H + 4}`} role="img" aria-label="Accuracy over time">
      <line x1={0} x2={W} y1={H - 0.95 * H} y2={H - 0.95 * H} className="goal" />
      <polyline points={pts((r) => r.accuracy)} className="line-acc" />
      <polyline points={pts((r) => r.timing)} className="line-timing" />
    </svg>
  );
}

/** Results and progress (plan L3.8 screen 4) */
export default function Results() {
  const [song, setSong] = useState<Song | null>(null);
  const [rows, setRows] = useState<LearnResult[]>([]);
  const [position, setPosition] = useState<Position | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('all');

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('song');
    if (!id) {
      setError('No song chosen. Open Results from the Learn page or the library.');
      return;
    }
    const lib = openLibraryStore();
    void Promise.all([loadSong(id, lib), openResultsStore().list(id), lib.getPosition(id)])
      .then(([s, r, p]) => {
        setSong(s);
        setRows(r);
        setPosition(p);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const size = (position?.size as SectionSize) ?? 'medium';
  const sections = useMemo(() => (song ? buildSections(song.timeline, { size }) : []), [song, size]);
  const byKey = useMemo(() => {
    const m = new Map<string, LearnResult[]>();
    for (const r of rows) if (r.rangeKey) m.set(r.rangeKey, [...(m.get(r.rangeKey) ?? []), r]);
    return m;
  }, [rows]);
  const units = useMemo(() => {
    const keys = [...sections.map((s) => s.key), ...[...byKey.keys()].filter((k) => !sections.some((s) => s.key === k))];
    return keys.map((key) => ({ key, name: unitName(key, sections), attempts: byKey.get(key) ?? [], progress: stageFor(byKey.get(key) ?? []) }));
  }, [sections, byKey]);

  const shown = filter === 'all' ? rows : rows.filter((r) => r.rangeKey === filter);
  const timedRows = shown.filter((r) => r.mode === 'test' || r.mode === 'rhythm');
  const offsets = timedRows.flatMap((r) => r.offsetsMs ?? []);
  const bias = offsets.length ? offsets.reduce((a, b) => a + b, 0) / offsets.length : 0;
  const tests = shown.filter((r) => r.mode === 'test');
  const latest = rows[rows.length - 1];
  const nextRec = latest?.rangeKey
    ? recommend({ attempts: byKey.get(latest.rangeKey) ?? [], tempo: latest.tempo, hasNext: true, canShrink: size !== 'small' })[0]
    : undefined;
  const mastered = units.filter((u) => u.progress.stage === 'mastered').length;

  return (
    <div className="results">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/library" className="ghost">
            ← Library
          </Link>
          {song && (
            <Link href={`/learn?song=${encodeURIComponent(song.id)}`} className="ghost">
              Practise
            </Link>
          )}
        </nav>
        <div className="learn-title">
          <strong>Results{song ? ` · ${song.title}` : ''}</strong>
          <span>
            {rows.length} attempts · {mastered} of {sections.length} sections mastered ({size} sections)
          </span>
        </div>
        {song && (
          <button className="ghost" onClick={() => void exportLearningData([song.id]).then((b) => download(b, `keysutra-${song.title.replace(/\W+/g, '_')}-results.json`))}>
            Export data (JSON)
          </button>
        )}
      </header>
      {error && <div className="toast error">{error}</div>}

      <main className="results-main">
        {nextRec && latest && (
          <section className="card rec" data-testid="results-rec">
            <small>Recommended next · {unitName(latest.rangeKey!, sections)}</small>
            <strong>{nextRec.title}</strong>
            <p>{nextRec.reason}</p>
            {song && (
              <Link className="primary button" href={`/learn?song=${encodeURIComponent(song.id)}`}>
                Go practise →
              </Link>
            )}
          </section>
        )}

        <section className="card">
          <h3>Mastery by section</h3>
          <table className="mastery-table" data-testid="mastery-table">
            <thead>
              <tr>
                <th>Part</th>
                <th>Stage</th>
                <th>Tests</th>
                <th>Best right</th>
                <th>Best on time</th>
                <th>Passed at</th>
              </tr>
            </thead>
            <tbody>
              {units
                .filter((u) => u.attempts.length || sections.some((s) => s.key === u.key))
                .map((u) => (
                  <tr key={u.key} className={`stage-${u.progress.stage}`} onClick={() => setFilter(filter === u.key ? 'all' : u.key)} aria-selected={filter === u.key}>
                    <td>{u.name}</td>
                    <td>
                      {STAGE_LABEL[u.progress.stage]}
                      {u.progress.stage === 'passed' ? ` (${u.progress.streak}/3)` : ''}
                    </td>
                    <td>{u.progress.tests}</td>
                    <td>{u.progress.tests ? pct(u.progress.bestAccuracy) : '–'}</td>
                    <td>{u.progress.tests ? pct(u.progress.bestTiming) : '–'}</td>
                    <td>{u.progress.bestPassTempo ? pct(u.progress.bestPassTempo) : '–'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="hint">Click a row to show only its attempts below.</p>
        </section>

        <section className="card">
          <h3>Timing {filter !== 'all' ? `· ${unitName(filter, sections)}` : ''}</h3>
          {offsets.length ? (
            <>
              <Histogram offsets={offsets} />
              <p data-testid="bias">
                {Math.abs(bias) < 15 ? 'No early/late bias' : bias < 0 ? `You tend to play early, by ${Math.round(-bias)} ms on average` : `You tend to play late, by ${Math.round(bias)} ms on average`} ({offsets.length} timed notes).
              </p>
            </>
          ) : (
            <p className="hint">Timing appears after a Test or Rhythm attempt.</p>
          )}
          <h3>Accuracy over time</h3>
          <HistoryChart tests={tests} />
          <p className="legend">
            <i className="dot acc" /> right notes <i className="dot timing" /> on time <i className="dot goal" /> 95% goal
          </p>
        </section>

        <section className="card">
          <h3>Attempts</h3>
          <table className="attempts">
            <thead>
              <tr>
                <th>When</th>
                <th>Part</th>
                <th>Mode</th>
                <th>Tempo</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {[...shown].reverse().map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{r.rangeKey ? unitName(r.rangeKey, sections) : `Section ${r.sectionIndex + 1}`}</td>
                  <td>{MODE_LABEL[r.mode] ?? r.mode}</td>
                  <td>{Math.round(r.tempo * 100)}%</td>
                  <td>
                    {r.mode === 'test'
                      ? `${pct(r.accuracy)} right, ${pct(r.timing)} on time · ${r.correct ?? 0} on time, ${(r.early ?? 0) + (r.late ?? 0)} early/late, ${r.wrong ?? 0} wrong, ${r.missed ?? 0} missed${r.criticalMissed ? ` (${r.criticalMissed} key notes)` : ''}`
                      : r.mode === 'rhythm'
                        ? `${pct(r.accuracy)} hit, ${pct(r.timing)} on beat · ${r.missed ?? 0} missed, ${r.extra ?? 0} extra`
                        : r.mode === 'practise'
                          ? `${r.cleanGroups}/${r.groupsTotal} first try, ${r.wrongPresses ?? 0} wrong keys`
                          : `watched ${r.loops}×`}
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={5} className="hint">
                    No attempts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </main>
    </div>
  );
}
