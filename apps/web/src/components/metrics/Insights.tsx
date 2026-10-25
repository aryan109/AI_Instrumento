'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { deriveMetrics, type DerivedMetrics, type MetricEvent } from '@keysutra/learning-engine';
import { openLibraryStore } from '@keysutra/storage';
import { metricsEnabled, setMetricsEnabled } from './track';

const fmt = (x: number | null, unit = '', digits = 0) => (x === null ? '—' : `${x.toFixed(digits)}${unit}`);

/**
 * Insights (plan §14): the learner's own usage numbers, computed on this device from events kept
 * on this device. Turning recording off stops it at once; "Delete" removes what was recorded.
 */
export default function Insights() {
  const [events, setEvents] = useState<MetricEvent[] | null>(null);
  const [on, setOn] = useState(true);
  const lib = typeof window === 'undefined' ? null : openLibraryStore();

  useEffect(() => {
    setOn(metricsEnabled());
    void openLibraryStore()
      .listMetrics<MetricEvent>()
      .then(setEvents);
  }, []);

  const m: DerivedMetrics | null = events ? deriveMetrics(events) : null;
  const rows: [string, string][] = m
    ? [
        ['Time to your first passed test (median per song)', fmt(m.timeToFirstPassMin, ' min', 1)],
        ['Sections mastered of those practised', m.masteryRate === null ? '—' : `${Math.round(m.masteryRate * 100)}%`],
        ['Songs fully mastered', String(m.songsCompleted)],
        ['Days you practised', String(m.practiceDays)],
        ['You came back every', fmt(m.returnEveryDays, ' days', 1)],
        ['Practice sessions', String(m.sessions)],
        ['Minutes of practice', fmt(m.practiceMinutes, '', 0)],
        ['Coach suggestions shown / taken', `${m.recommendationsShown} / ${m.recommendationsAccepted}`],
        ['Videos exported (finished)', `${m.exportsStarted} (${m.exportsCompleted})`],
        ['Songs exported more than once', String(m.repeatExports)],
        ['Time to make a video (median)', fmt(m.timeToExportMin, ' min', 1)],
      ]
    : [];

  const exportJson = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), events }, null, 1)], { type: 'application/json' }));
    a.download = 'keysutra-usage-events.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="lessons">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/learn" className="ghost">
            ← Learn
          </Link>
          <Link href="/library" className="ghost">
            Library
          </Link>
          <Link href="/privacy" className="ghost">
            Privacy
          </Link>
        </nav>
        <div className="learn-title">
          <h1 className="page-title">Insights</h1>
          <span>Your own usage, worked out on this device from events kept on this device. Nothing is sent anywhere unless you turn sync on.</span>
        </div>
      </header>
      <main className="lessons-main sync-main">
        <section className="analysis">
          <label className="check">
            <input
              type="checkbox"
              checked={on}
              onChange={(e) => {
                setOn(e.target.checked);
                setMetricsEnabled(e.target.checked);
              }}
              data-testid="metrics-toggle"
            />{' '}
            Record usage events on this device (to show the numbers below)
          </label>
          <div className="an-row">
            <button className="ghost" onClick={exportJson} disabled={!events?.length}>
              Download my events (JSON)
            </button>
            <button
              className="ghost danger"
              onClick={async () => {
                await lib?.clearMetrics();
                setEvents([]);
              }}
              disabled={!events?.length}
            >
              Delete recorded events
            </button>
            <span className="hint" data-testid="metrics-count">
              {events ? `${events.length} event${events.length === 1 ? '' : 's'} recorded` : ''}
            </span>
          </div>
        </section>
        <section className="analysis">
          <h2 className="section-title">Your numbers</h2>
          <table className="attempts inventory" data-testid="insights">
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k}>
                  <th scope="row">{k}</th>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </main>
    </div>
  );
}
