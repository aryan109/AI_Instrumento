/**
 * Transport to services/api over HTTP. Network failures and server errors throw, so the engine
 * keeps its op log and retries with backoff; a 429 says how long to wait (Retry-After).
 */
import type { Op, OpResult, PullResult, Transport } from './protocol';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export class HttpTransport implements Transport {
  constructor(
    private readonly base: string,
    private readonly token: () => string | null,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const t = this.token();
    if (!t) throw new HttpError(401, 'not signed in');
    const r = await this.fetchImpl(`${this.base}${path}`, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${t}`, ...(init.headers ?? {}) } });
    if (!r.ok) {
      const body = await r.json().catch(() => ({}) as { detail?: string });
      throw new HttpError(r.status, (body as { detail?: string }).detail ?? r.statusText, Number(r.headers.get('retry-after')) || undefined);
    }
    return (await r.json()) as T;
  }

  async push(ops: Op[]): Promise<OpResult[]> {
    return (await this.call<{ results: OpResult[] }>('/sync/push', { method: 'POST', body: JSON.stringify({ ops }) })).results;
  }

  pull(cursor: number, limit: number): Promise<PullResult> {
    return this.call<PullResult>(`/sync/pull?cursor=${cursor}&limit=${limit}`);
  }
}

/** sign in on a local API with dev auth (KEYSUTRA_DEV_AUTH=1) */
export async function devLogin(base: string, email: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<{ token: string; userId: string }> {
  const r = await fetchImpl(`${base}/auth/dev-login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  if (!r.ok) throw new HttpError(r.status, (await r.json().catch(() => ({}))).detail ?? r.statusText);
  return r.json();
}
