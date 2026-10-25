'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { Conflict } from '@keysutra/sync';
import { AppSync, loadSyncConfig, saveSyncConfig, type SyncConfig } from './appSync';

const INVENTORY: { what: string; where: string }[] = [
  { what: 'Practice results (every attempt), positions, Learn settings', where: 'synced when sync is on' },
  { what: 'Your lessons, section edits, drop markers, lyrics, analysis corrections', where: 'synced when sync is on; conflicting edits are never overwritten' },
  { what: 'Imported MIDI files', where: 'synced when sync is on (the file is stored on your sync server)' },
  { what: 'Recordings (audio / video)', where: 'this device only' },
  { what: 'Rendered videos', where: 'this device only (the exporter runs here)' },
  { what: 'Analytics / tracking', where: 'none: nothing is sent anywhere without sync' },
];

const describe = (v: unknown) => {
  if (v === undefined || v === null) return 'deleted';
  if (typeof v === 'object' && v && 'title' in v) return `“${String((v as { title: unknown }).title)}”`;
  const s = JSON.stringify(v);
  return s.length > 80 ? `${s.slice(0, 80)}…` : s;
};

/**
 * Sync & privacy (plans X4, X7): sync is opt-in; this page says what syncs and what stays on the
 * device, signs in to the sync server, shows the unsynced count and last sync, and asks the
 * learner to settle conflicts (keep mine / keep theirs / keep both for lessons).
 */
export default function SyncPage() {
  const [cfg, setCfg] = useState<SyncConfig | null>(null);
  const [sync, setSync] = useState<AppSync | null>(null);
  const [email, setEmail] = useState('');
  const [base, setBase] = useState('http://127.0.0.1:8100');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [status, setStatus] = useState({ pending: 0, last: null as number | null, conflicts: [] as readonly Conflict[] });

  const refresh = useCallback((s: AppSync | null) => {
    if (s) setStatus({ pending: s.engine.pendingCount, last: s.engine.lastSyncAt, conflicts: [...s.engine.conflicts] });
  }, []);

  useEffect(() => {
    const c = loadSyncConfig();
    setCfg(c);
    setBase(c.base);
    setEmail(c.email ?? '');
    void AppSync.open(c).then((s) => {
      setSync(s);
      refresh(s);
    });
  }, [refresh]);

  const run = async (s = sync) => {
    if (!s) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await s.run();
      setMsg(`Synced: ${r.pushed} sent, ${r.pulled} received${r.conflicts ? `, ${r.conflicts} conflict${r.conflicts > 1 ? 's' : ''} to settle` : ''}.`);
    } catch (e) {
      setMsg(`Could not sync (${(e as Error).message}). Your changes are kept and will be sent next time.`);
    } finally {
      refresh(s);
      setBusy(false);
    }
  };

  const signIn = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const c = await AppSync.signIn(base.replace(/\/$/, ''), email.trim());
      setCfg(c);
      const s = await AppSync.open(c);
      setSync(s);
      await run(s);
    } catch (e) {
      setMsg(`Could not sign in: ${(e as Error).message}. Is the sync server running (npm run dev:api)?`);
    } finally {
      setBusy(false);
    }
  };

  const resolve = async (c: Conflict, how: 'mine' | 'theirs' | 'both') => {
    if (!sync) return;
    sync.engine.resolve(c.key, how);
    refresh(sync);
    await run();
  };

  if (!cfg) return null;
  const on = cfg.enabled && !!cfg.token;

  return (
    <div className="lessons syncpage">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/learn" className="ghost">
            ← Learn
          </Link>
          <Link href="/library" className="ghost">
            Library
          </Link>
        </nav>
        <div className="learn-title">
          <strong>Sync &amp; privacy</strong>
          <span>KeySutra works fully offline. Sync is optional: turn it on to use the same progress and lessons on another device.</span>
        </div>
      </header>
      <main className="lessons-main sync-main">
        <section className="analysis">
          <h3>What stays where</h3>
          <table className="attempts inventory" data-testid="inventory">
            <tbody>
              {INVENTORY.map((r) => (
                <tr key={r.what}>
                  <td>{r.what}</td>
                  <td>{r.where}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {!on ? (
          <section className="analysis" data-testid="sync-off">
            <h3>Sync is off</h3>
            <label className="row">
              Sync server
              <input value={base} onChange={(e) => setBase(e.target.value)} aria-label="Sync server" />
            </label>
            <label className="row">
              E-mail
              <input value={email} onChange={(e) => setEmail(e.target.value)} aria-label="E-mail" placeholder="you@example.com" />
            </label>
            <label className="check">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-label="I agree to sync" /> Send the data marked “synced” above to this sync server. You can turn it off and delete it there at any time.
            </label>
            <button className="primary" onClick={() => void signIn()} disabled={!consent || busy || !/^[^@\s]+@[^@\s]+$/.test(email.trim())} data-testid="sync-on">
              Turn sync on
            </button>
            <p className="hint">On this computer the sync server is local (npm run dev:api, sign-in by e-mail for development). A real deployment uses a proper sign-in provider.</p>
          </section>
        ) : (
          <section className="analysis" data-testid="sync-on-panel">
            <h3>Sync is on · {cfg.email}</h3>
            <p data-testid="sync-status">
              {status.pending} change{status.pending === 1 ? '' : 's'} not yet synced · last sync {status.last ? new Date(status.last).toLocaleTimeString() : 'never'}
              {status.conflicts.length ? ` · ${status.conflicts.length} conflict${status.conflicts.length > 1 ? 's' : ''}` : ''}
            </p>
            <div className="an-row">
              <button className="primary" onClick={() => void run()} disabled={busy} data-testid="sync-now">
                {busy ? 'Syncing…' : 'Sync now'}
              </button>
              <button
                className="ghost"
                onClick={async () => {
                  await AppSync.signOut();
                  setCfg(loadSyncConfig());
                  setSync(null);
                }}
              >
                Turn sync off on this device
              </button>
              <button
                className="ghost danger"
                onClick={async () => {
                  if (!sync || !confirm('Delete everything stored on the sync server for this account? This device keeps its own copy.')) return;
                  await sync.deleteCloudData();
                  setCfg(loadSyncConfig());
                  setSync(null);
                  setMsg('Your data on the sync server was deleted.');
                }}
                data-testid="delete-cloud"
              >
                Delete my data on the server
              </button>
            </div>
            {status.conflicts.length > 0 && (
              <>
                <h4>Settle these (nothing is overwritten until you choose)</h4>
                <ul className="an-list" data-testid="conflicts">
                  {status.conflicts.map((c) => (
                    <li key={c.key}>
                      <span className="an-value">
                        {c.kind} {c.id}
                      </span>
                      <span className="conf">
                        this device: {describe(c.mine.deleted ? null : c.mine.data)} · other device: {describe(c.theirs.deleted ? null : c.theirs.data)}
                      </span>
                      <button className="link" onClick={() => void resolve(c, 'mine')}>
                        keep mine
                      </button>
                      <button className="link" onClick={() => void resolve(c, 'theirs')}>
                        keep theirs
                      </button>
                      {c.kind === 'lesson' && (
                        <button className="link" onClick={() => void resolve(c, 'both')}>
                          keep both
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}
        {msg && (
          <p className="hint" data-testid="sync-msg">
            {msg}
          </p>
        )}
      </main>
    </div>
  );
}
