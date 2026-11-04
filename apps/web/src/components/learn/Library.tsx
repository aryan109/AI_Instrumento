'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { openLibraryStore, openResultsStore, type LibraryStore, type Position } from '@keysutra/storage';
import { listExamples, importMidi } from './songs';
import { exportLearningData, download } from './exportData';
import { IMPORT_RIGHTS_NOTE } from '../privacy/notes';
import Welcome from './Welcome';
import LightDeviceHint from '../play/LightDeviceHint';

type Row = { id: string; title: string; source: 'example' | 'import'; sub: string; position?: Position };

function Ring({ done, total }: { done: number; total: number }) {
  const r = 16;
  const c = 2 * Math.PI * r;
  const share = total ? done / total : 0;
  return (
    <svg className="ring" viewBox="0 0 40 40" width="44" height="44" role="img" aria-label={`${done} of ${total} mastered`}>
      <circle cx="20" cy="20" r={r} className="ring-bg" />
      <circle cx="20" cy="20" r={r} className="ring-fg" strokeDasharray={`${share * c} ${c}`} transform="rotate(-90 20 20)" />
      <text x="20" y="24" textAnchor="middle">
        {Math.round(share * 100)}%
      </text>
    </svg>
  );
}

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};

/** Song library (plan L3.8 screen 1): examples and imports, progress per song, continue where you left off. */
export default function Library() {
  const router = useRouter();
  const lib = useRef<LibraryStore | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const store = (lib.current ??= openLibraryStore());
    const [songs, positions] = await Promise.all([store.listSongs(), store.listPositions()]);
    const pos = new Map(positions.map((p) => [p.songId, p]));
    let examples: string[] = [];
    try {
      examples = await listExamples();
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
    setRows([
      ...songs.map((x): Row => ({ id: x.id, title: x.title, source: 'import', sub: `${x.sourceName} · imported ${ago(x.addedAt)}`, position: pos.get(x.id) })),
      ...examples.map((n): Row => ({ id: `example:${n}`, title: n.replace(/\.midi?$/i, ''), source: 'example', sub: 'Example', position: pos.get(`example:${n}`) })),
    ]);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const recent = rows.filter((r) => r.position).sort((a, b) => b.position!.at - a.position!.at)[0];

  const onImport = async (file: File) => {
    setBusy(true);
    try {
      const song = await importMidi(file, (lib.current ??= openLibraryStore()));
      router.push(`/learn?song=${encodeURIComponent(song.id)}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const remove = async (row: Row) => {
    if (!window.confirm(`Remove "${row.title}" and its progress from this device?`)) return;
    await lib.current?.deleteSong(row.id);
    await openResultsStore().clear(row.id);
    await refresh();
  };

  return (
    <div className="library">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/" className="ghost">
            ← Studio
          </Link>
          <Link href="/learn" className="ghost">
            Learn
          </Link>
          <Link href="/play" className="ghost">
            Play
          </Link>
          <Link href="/help" className="ghost">
            Help
          </Link>
          <Link href="/compose" className="ghost">
            Compose
          </Link>
          <Link href="/teach" className="ghost">
            Classes
          </Link>
          <Link href="/insights" className="ghost">
            Insights
          </Link>
          <Link href="/sync" className="ghost">
            Sync
          </Link>
          <Link href="/privacy" className="ghost">
            Privacy
          </Link>
        </nav>
        <div className="learn-title">
          <strong>Your songs</strong>
          <span>Everything is saved on this device</span>
        </div>
        <button className="ghost" onClick={() => void exportLearningData().then((b) => download(b, `keysutra-learning-${new Date().toISOString().slice(0, 10)}.json`))}>
          Export all data
        </button>
        <label className="upload small" title={IMPORT_RIGHTS_NOTE}>
          <input type="file" accept=".mid,.midi" disabled={busy} onChange={(e) => e.target.files?.[0] && void onImport(e.target.files[0])} />
          <span>{busy ? 'Importing…' : 'Import MIDI'}</span>
        </label>
      </header>
      <LightDeviceHint />
      {error && <div className="toast error">{error}</div>}

      <main className="library-main">
        <Welcome />
        {recent?.position && (
          <section className="continue" data-testid="continue">
            <div>
              <small>Continue where you left off</small>
              <strong>{recent.title}</strong>
              <span>
                {recent.position.plan === 'bracket' ? `Bracketed step ${recent.position.stepIndex + 1}` : `Section ${recent.position.sectionIndex + 1}`} · {recent.position.mode} ·{' '}
                {Math.round(recent.position.tempo * 100)}% tempo · {ago(recent.position.at)}
              </span>
            </div>
            <Link className="primary button" href={`/learn?song=${encodeURIComponent(recent.id)}`}>
              Continue →
            </Link>
          </section>
        )}
        <ul className="song-list" aria-label="Songs">
          {rows.map((row) => (
            <li key={row.id} className="song-row">
              <Ring done={row.position?.mastered ?? 0} total={row.position?.total ?? 0} />
              <div className="song-info">
                <strong>{row.title}</strong>
                <span>
                  {row.sub}
                  {row.position ? ` · ${row.position.mastered}/${row.position.total} mastered · last practised ${ago(row.position.at)}` : ' · not started'}
                </span>
              </div>
              <div className="song-actions">
                <Link className="primary button" href={`/learn?song=${encodeURIComponent(row.id)}`}>
                  {row.position ? 'Continue' : 'Start'}
                </Link>
                <Link className="ghost" href={`/results?song=${encodeURIComponent(row.id)}`}>
                  Results
                </Link>
                <Link className="ghost" href={`/compose?song=${encodeURIComponent(row.id)}`}>
                  Compose
                </Link>
                {row.source === 'import' && (
                  <button className="ghost" onClick={() => void remove(row)} aria-label={`Remove ${row.title}`}>
                    Remove
                  </button>
                )}
              </div>
            </li>
          ))}
          {!rows.length && <li className="hint">No songs yet. Import a MIDI file to start.</li>}
        </ul>
      </main>
    </div>
  );
}
