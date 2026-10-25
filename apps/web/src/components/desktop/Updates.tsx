'use client';

import { useState } from 'react';

/**
 * "Check for updates" in the desktop app: the signed updater (a build made with
 * `npm run build:release`) checks the update feed, verifies the download's signature, installs it
 * and asks for a restart. A build without the updater says so.
 */
export default function Updates() {
  const [state, setState] = useState<string | null>(null);
  const check = async () => {
    setState('Checking…');
    try {
      const { check: find } = await import('@tauri-apps/plugin-updater');
      const update = await find();
      if (!update) return setState('KeySutra is up to date.');
      setState(`Downloading ${update.version}…`);
      await update.downloadAndInstall();
      setState(`KeySutra ${update.version} is installed. Close and open the app to use it.`);
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      setState(/not (allowed|found)|plugin/i.test(msg) ? 'Updates are not turned on in this build (see docs/setup/SIGNING_AND_UPDATES.md).' : `Could not check for updates: ${msg}`);
    }
  };
  return (
    <p className="row">
      <button className="ghost" onClick={() => void check()} data-testid="check-updates">
        Check for updates
      </button>{' '}
      {state && <span role="status">{state}</span>}
    </p>
  );
}
