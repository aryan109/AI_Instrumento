'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppSync } from './appSync';

/** header badge: sync off, or the unsynced count / conflicts; syncs every minute while open */
export default function SyncBadge() {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    void AppSync.open().then((s) => {
      if (!live) return;
      if (!s) return setLabel('Sync off');
      const show = () => live && setLabel(s.engine.conflicts.length ? `Sync: ${s.engine.conflicts.length} to settle` : s.engine.pendingCount ? `Sync: ${s.engine.pendingCount} waiting` : 'Synced');
      const tick = () => void s.run().then(show, show);
      tick();
      timer = setInterval(tick, 60_000);
    });
    return () => {
      live = false;
      if (timer) clearInterval(timer);
    };
  }, []);
  if (!label) return null;
  return (
    <Link href="/sync" className="ghost sync-badge" data-testid="sync-badge" title="Sync & privacy">
      {label}
    </Link>
  );
}
