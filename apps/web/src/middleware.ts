import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE, accessCode, accessToken, isOpenPath, sameString } from './access';

/** on the hub, every page and API asks for the access code once per device (see access.ts) */
export async function middleware(req: NextRequest) {
  const code = accessCode();
  const { pathname, search } = req.nextUrl;
  if (!code || isOpenPath(pathname)) return NextResponse.next();
  const cookie = req.cookies.get(ACCESS_COOKIE)?.value ?? '';
  if (cookie && sameString(cookie, await accessToken(code))) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'access code needed' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/unlock';
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

// the Node runtime reads KEYSUTRA_ACCESS_CODE when the hub starts, not when the app is built
export const config = { runtime: 'nodejs', matcher: '/((?!_next/static|_next/image).*)' };
