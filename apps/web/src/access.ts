/**
 * The hub's access code (internal use only). The hub passes the code in KEYSUTRA_ACCESS_CODE; a
 * device that typed it once keeps a cookie holding a keyed hash of it, never the code itself. The
 * apps (their pages come from the app, not the hub) keep the same hash and send it with each request.
 * Without the variable (the dev server, the desktop app) nothing is asked.
 */
export const ACCESS_COOKIE = 'ks_access';
/** the phone and desktop apps send the same value as a header, or in the address of a video */
export const ACCESS_HEADER = 'x-keysutra-key';
export const ACCESS_QUERY = 'k';
export const ACCESS_MAX_AGE = 60 * 60 * 24 * 365;

export function accessCode(): string | null {
  return process.env.KEYSUTRA_ACCESS_CODE || null;
}

/** codes compare without case, spaces or dashes: "abcd efgh" matches "ABCD-EFGH" */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[\s-]/g, '');
}

/** the cookie value for a code: HMAC-SHA256 keyed by the code, base64url */
export async function accessToken(code: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(normalizeCode(code)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('keysutra-access-v1')));
  let s = '';
  for (const b of sig) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** constant-time string comparison */
export function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** paths that stay open: the unlock page and what it needs to load */
export function isOpenPath(pathname: string): boolean {
  return (
    pathname === '/unlock' ||
    pathname === '/api/hub/unlock' ||
    pathname.startsWith('/_next/') ||
    pathname === '/favicon.ico' ||
    pathname === '/manifest.webmanifest'
  );
}

/** where to go after unlocking: a path on this site only */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/play';
}

/** where the KeySutra apps' pages come from (Tauri: Windows/Android use http(s)://tauri.localhost, Apple tauri://localhost) */
export function isAppOrigin(origin: string | null): boolean {
  return !!origin && /^(https?:\/\/tauri\.localhost|tauri:\/\/localhost)$/.test(origin);
}

/** CORS headers that let the apps call the hub's API and play its videos */
export function corsHeaders(origin: string): Record<string, string> {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': `${ACCESS_HEADER}, content-type, range`,
    'access-control-expose-headers': 'content-length, content-range, accept-ranges',
    'access-control-max-age': '600',
    vary: 'origin',
  };
}
