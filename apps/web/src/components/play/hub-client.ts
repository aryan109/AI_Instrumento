/**
 * Where the Play page finds the hub.
 *   In a browser opened from the hub: the page's own address, and the access cookie.
 *   In the phone or desktop app: its pages come from the app itself, so the hub's address and the
 *   key it gave back for the access code are kept on the device and sent with every request (the
 *   key in a header, or in a video's address, which cannot carry headers).
 */
import { isDesktop } from '../desktop/bridge';

export interface HubLink {
  base: string;
  key: string;
}

const STORE = 'keysutra.hub';
export const DEFAULT_HUB = 'http://keysutra.local';

/** true where the hub has to be reached by its address (inside the apps) */
export const needsHubAddress = () => isDesktop();

export function hubLink(): HubLink | null {
  if (!needsHubAddress()) return { base: '', key: '' };
  try {
    const j = JSON.parse(localStorage.getItem(STORE) ?? 'null') as HubLink | null;
    return j?.base ? j : null;
  } catch {
    return null;
  }
}

export function forgetHub() {
  try {
    localStorage.removeItem(STORE);
  } catch {}
}

/** "keysutra.local", "192.168.1.20:3000" or a full address → http://… without a trailing slash */
export function normalizeHubAddress(input: string): string {
  let v = input.trim().replace(/\/+$/, '');
  if (!v) return DEFAULT_HUB;
  if (!/^https?:\/\//i.test(v)) v = `http://${v}`;
  return v.replace(/\/play$/, '');
}

/** check the address and the access code with the hub; on success they are kept on this device */
export async function connectHub(address: string, code: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const base = normalizeHubAddress(address);
  const r = await fetch(`${base}/api/hub/unlock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).catch(() => null);
  if (!r) return { ok: false, error: `No hub answers at ${base}. Is it running, and is this device on the same Wi-Fi? Try its number address (the hub prints it).` };
  const j = (await r.json().catch(() => ({}))) as { key?: string; error?: string };
  if (!r.ok || typeof j.key !== 'string') return { ok: false, error: j.error ?? `The hub answered ${r.status}.` };
  try {
    localStorage.setItem(STORE, JSON.stringify({ base, key: j.key } satisfies HubLink));
  } catch {
    return { ok: false, error: 'This device would not save the hub address.' };
  }
  return { ok: true };
}

/** a hub address for an element such as <video src> (the key goes in the address) */
export function hubUrl(path: string): string {
  const link = hubLink();
  if (!link?.base) return path;
  return link.key ? `${link.base}${path}${path.includes('?') ? '&' : '?'}k=${encodeURIComponent(link.key)}` : `${link.base}${path}`;
}

/** fetch from the hub; null when it cannot be reached */
export function hubFetch(path: string, init: RequestInit = {}): Promise<Response | null> {
  const link = hubLink();
  if (link === null) return Promise.resolve(null);
  const headers = new Headers(init.headers);
  if (link.key) headers.set('x-keysutra-key', link.key);
  return fetch(`${link.base}${path}`, { ...init, headers }).catch(() => null);
}
