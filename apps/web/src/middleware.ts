import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, ACCESS_HEADER, ACCESS_QUERY, accessCode, accessToken, corsHeaders, isAppOrigin, isOpenPath, sameString } from './access';

/**
 * On the hub, every page and API asks for the access code once per device (see access.ts). Browsers
 * send it as a cookie; the phone and desktop apps as a header, or in a video's address.
 */
export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const origin = req.headers.get('origin');
  const app = pathname.startsWith('/api/hub/') && isAppOrigin(origin) ? corsHeaders(origin!) : null;
  if (app && req.method === 'OPTIONS') return new NextResponse(null, { status: 204, headers: app });
  const pass = () => {
    const res = NextResponse.next();
    if (app) for (const [k, v] of Object.entries(app)) res.headers.set(k, v);
    return res;
  };

  const code = accessCode();
  if (!code || isOpenPath(pathname)) return pass();
  const token = await accessToken(code);
  const given = req.cookies.get(ACCESS_COOKIE)?.value || req.headers.get(ACCESS_HEADER) || req.nextUrl.searchParams.get(ACCESS_QUERY) || '';
  if (given && sameString(given, token)) return pass();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'access code needed' }, { status: 401, headers: app ?? undefined });
  const url = req.nextUrl.clone();
  url.pathname = '/unlock';
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

// the Node runtime reads KEYSUTRA_ACCESS_CODE when the hub starts, not when the app is built
export const config = { runtime: 'nodejs', matcher: '/((?!_next/static|_next/image).*)' };
