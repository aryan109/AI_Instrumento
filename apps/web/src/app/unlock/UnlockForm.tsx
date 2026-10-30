'use client';
import { useSearchParams } from 'next/navigation';

/** a plain form: it works before the page's script has loaded, even on old phones */
export default function UnlockForm() {
  const q = useSearchParams();
  const next = q.get('next') ?? '/play';
  return (
    <form method="post" action="/api/hub/unlock" className="unlock-form">
      <label htmlFor="code">Access code</label>
      <input id="code" name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCD-EFGH" required autoFocus />
      <input type="hidden" name="next" value={next} />
      <button className="primary" type="submit">
        Open
      </button>
      <p className="hint" role="status">
        {q.get('wrong') ? 'That code is not right. Check it on the hub computer.' : q.get('wait') ? 'Too many tries. Wait a minute, then try again.' : 'Ask whoever runs the hub. Each device asks once.'}
      </p>
    </form>
  );
}
