'use client';

import { useEffect, useState } from 'react';
import { analyzerBase } from './bridge';

/**
 * In the desktop / phone app: where the song analyzer runs. On the same computer it is
 * http://127.0.0.1:8000; a phone or tablet uses the computer's address on the Wi-Fi, e.g.
 * http://192.168.1.20:8000 (start the analyzer with --host 0.0.0.0, see docs/setup/ANDROID.md).
 */
export default function AnalyzerAddress() {
  const [value, setValue] = useState('');
  const [state, setState] = useState<string | null>(null);
  useEffect(() => setValue(analyzerBase()), []);
  const save = async () => {
    const v = value.trim().replace(/\/$/, '');
    try {
      localStorage.setItem('keysutra.analyzer', v);
    } catch {
      /* storage blocked */
    }
    setState('Checking…');
    const ok = await fetch(`${v}/examples`).then((r) => r.ok, () => false);
    setState(ok ? 'Connected to the analyzer.' : 'Saved, but the analyzer does not answer there (is it running, and on this Wi-Fi?).');
  };
  return (
    <div className="row" data-testid="analyzer-address">
      <label>
        Song analyzer address{' '}
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="http://127.0.0.1:8000" aria-label="Song analyzer address" />
      </label>{' '}
      <button className="ghost" onClick={() => void save()}>
        Save
      </button>{' '}
      {state && <span role="status">{state}</span>}
    </div>
  );
}
