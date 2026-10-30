'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { DB_NAME, DOC_TABLES, docBackend } from '@keysutra/storage';
import { EXPORT_RIGHTS_NOTE, IMPORT_RIGHTS_NOTE, INVENTORY } from './notes';
import { getMotionPref, setMotionPref, type MotionPref } from '../motion';
import { dbPath, logsDir } from '../desktop/bridge';
import Updates from '../desktop/Updates';
import AnalyzerAddress from '../desktop/AnalyzerAddress';
import BluetoothMidi from '../desktop/BluetoothMidi';

const LICENCES: { what: string; licence: string }[] = [
  { what: 'Piano sound: Salamander Grand Piano V3 by Alexander Holm', licence: 'CC-BY 3.0 (attribution required — this line)' },
  { what: 'Fonts: Cinzel, Outfit (bundled for video export)', licence: 'SIL Open Font License 1.1' },
  { what: 'Music notation font: Bravura (via VexFlow)', licence: 'SIL Open Font License 1.1' },
  { what: 'VexFlow, Tone.js, three.js, postprocessing, React, Next.js', licence: 'MIT' },
  { what: 'Example song: Jana Gana Mana (national anthem of India), MIDI arrangement in examples/', licence: 'check the arrangement’s source before publishing videos' },
  { what: 'Example song: Laxmi Mata Aarti (traditional devotional song), MIDI arrangement in examples/', licence: 'check the arrangement’s source before publishing videos' },
];

/**
 * Privacy, rights and trust (plan X7, R7): what stays where, rights reminders, how a takedown
 * request is handled, students and minors, licences and attribution, a local feedback report, and
 * deleting everything this app stored in this browser.
 */
export default function PrivacyPage() {
  const [feedback, setFeedback] = useState('');
  const [wiped, setWiped] = useState(false);
  const [motion, setMotion] = useState<MotionPref>('system');
  useEffect(() => setMotion(getMotionPref()), []);
  const [logs, setLogs] = useState<string | null>(null);
  useEffect(() => void logsDir().then(setLogs), []);
  const [db, setDb] = useState<string | null>(null);
  useEffect(() => void dbPath().then(setDb), []);

  const report = () => {
    const body = {
      createdAt: new Date().toISOString(),
      page: location.pathname,
      userAgent: navigator.userAgent,
      screen: `${screen.width}x${screen.height} @${devicePixelRatio}`,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      midi: 'requestMIDIAccess' in navigator,
      message: feedback,
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(body, null, 1)], { type: 'application/json' }));
    a.download = `keysutra-feedback-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const wipe = async () => {
    if (!confirm('Delete every song, lesson, result, recording and setting this app stored in this browser? This cannot be undone. (Data on a sync server is not touched; delete it on the Sync page.)')) return;
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase(DB_NAME);
      r.onsuccess = r.onerror = r.onblocked = () => resolve();
    });
    // the desktop app keeps its data in a SQLite file: empty every table there too
    const doc = docBackend();
    if (doc) for (const t of DOC_TABLES) await doc.clear(t);
    for (const k of Object.keys(localStorage)) if (k.startsWith('keysutra')) localStorage.removeItem(k);
    setWiped(true);
  };

  return (
    <div className="lessons">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/learn" className="ghost">
            ← Learn
          </Link>
          <Link href="/sync" className="ghost">
            Sync
          </Link>
          <Link href="/insights" className="ghost">
            Insights
          </Link>
        </nav>
        <div className="learn-title">
          <h1 className="page-title">Privacy, rights &amp; help</h1>
          <span>KeySutra keeps your music and your practice on this device. You decide what, if anything, leaves it.</span>
        </div>
      </header>
      <main className="lessons-main sync-main">
        {logs && (
          <section className="analysis" data-testid="desktop-logs">
            <h2 className="section-title">The app (desktop, phone, tablet)</h2>
            <p className="hint">
              If the app hits an error or crashes, it writes what happened to a file on this computer — nothing is sent anywhere. To report a problem, attach the newest file from:
            </p>
            <code>{logs}</code>
            {db && (
              <>
                <p className="hint">Your songs, lessons, results and recordings are in one database file (back it up to keep them):</p>
                <code data-testid="desktop-db">{db}</code>
              </>
            )}
            <AnalyzerAddress />
            <BluetoothMidi />
            <Updates />
          </section>
        )}
        <section className="analysis">
          <h2 className="section-title">What stays where</h2>
          <table className="attempts inventory" data-testid="privacy-inventory">
            <tbody>
              {INVENTORY.map((r) => (
                <tr key={r.what}>
                  <th scope="row">{r.what}</th>
                  <td>{r.where}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">Piano sounds</th>
                <td>included with KeySutra (Salamander Grand Piano, CC-BY 3.0): nothing is downloaded</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="analysis">
          <h2 className="section-title">Music rights</h2>
          <ul>
            <li>{IMPORT_RIGHTS_NOTE}</li>
            <li>{EXPORT_RIGHTS_NOTE}</li>
            <li>Lyrics: practising with them privately is fine; you confirm a rights note before importing them, and again before putting them in a video.</li>
            <li>Analysis, arrangement and raga suggestions are labelled as suggestions; they are not claims about the original work.</li>
          </ul>
          <h3 className="section-title">Takedown requests</h3>
          <p>
            KeySutra does not publish anything: songs and videos stay with the person who made them. If a sync server is run for others, its operator follows the process in <code>docs/privacy/takedown.md</code>: acknowledge within 2 working days, remove or disable the
            content while it is reviewed, tell the account holder, keep a record, and restore it only on a valid counter-notice.
          </p>
        </section>

        <section className="analysis">
          <h2 className="section-title">Students and children</h2>
          <p>
            Learning works without any account. Turning sync on asks you to confirm you are 16 or older, or that a parent or guardian agreed. Teachers should only sync a student’s device with the parent’s agreement, and share lessons as files rather than
            collecting students’ data. Nothing is used for advertising, and there is no tracking.
          </p>
        </section>

        <section className="analysis">
          <h2 className="section-title">Licences and credits</h2>
          <table className="attempts inventory" data-testid="licences">
            <tbody>
              {LICENCES.map((l) => (
                <tr key={l.what}>
                  <th scope="row">{l.what}</th>
                  <td>{l.licence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="analysis">
          <h2 className="section-title">Accessibility</h2>
          <label className="row" htmlFor="motion">
            Motion
          </label>
          <select
            id="motion"
            value={motion}
            onChange={(e) => {
              const v = e.target.value as MotionPref;
              setMotion(v);
              setMotionPref(v);
            }}
            data-testid="motion-pref"
          >
            <option value="system">Follow my system setting</option>
            <option value="reduce">Reduce motion (no shake, bursts or camera moves)</option>
            <option value="full">Full motion</option>
          </select>
          <p className="hint">Judged notes are marked with symbols and shapes as well as colour: ✓ right, ≈ early or late, ○ missed (also drawn hollow), × wrong key. Everything works from the keyboard: Space starts and stops, Tab moves between controls.</p>
        </section>

        <section className="analysis">
          <h2 className="section-title">Help and feedback</h2>
          <p>
            Known problems and their status: <code>docs/known-issues.md</code>. What each analysis can and cannot do: <code>docs/analysis-limitations.md</code>.
          </p>
          <label htmlFor="feedback">Describe a problem or an idea</label>
          <textarea id="feedback" rows={4} value={feedback} onChange={(e) => setFeedback(e.target.value)} className="feedback" />
          <div className="an-row">
            <button className="ghost" onClick={report} disabled={!feedback.trim()} data-testid="feedback-report">
              Save a feedback report (to send yourself)
            </button>
            <span className="hint">The report is a file on this device: it includes your browser and screen, never your songs or results.</span>
          </div>
        </section>

        <section className="analysis">
          <h2 className="section-title">Delete everything on this device</h2>
          <button className="ghost danger" onClick={() => void wipe()} data-testid="wipe-device">
            Delete all KeySutra data in this browser
          </button>
          {wiped && (
            <p className="hint" data-testid="wiped">
              Done. Reload the page to start fresh.
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
