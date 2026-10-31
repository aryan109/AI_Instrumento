import { NextResponse } from 'next/server';
import { ACCESS_COOKIE, ACCESS_MAX_AGE, accessCode, accessToken, normalizeCode, safeNext, sameString } from '@/access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** after 5 wrong codes in a minute, every attempt waits until the minute is over */
const MAX_WRONG = 5;
let wrong: number[] = [];

/**
 * The unlock form posts here: a right code sets the cookie and goes on, a wrong one goes back.
 * The apps post JSON { code } instead and get { key } back, which they send with every request.
 */
export async function POST(req: Request) {
  const json = (req.headers.get('content-type') ?? '').includes('application/json');
  let typed = '';
  let next = '/play';
  if (json) {
    const body = (await req.json().catch(() => ({}))) as { code?: unknown };
    typed = String(body.code ?? '');
  } else {
    const form = await req.formData().catch(() => null);
    typed = String(form?.get('code') ?? '');
    next = safeNext(String(form?.get('next') ?? ''));
  }
  const back = (why: 'wrong' | 'wait') =>
    json
      ? NextResponse.json({ error: why === 'wrong' ? 'That code is not right.' : 'Too many tries. Wait a minute.' }, { status: why === 'wrong' ? 401 : 429 })
      : new NextResponse(null, { status: 303, headers: { location: `/unlock?${why}=1&next=${encodeURIComponent(next)}` } });

  const code = accessCode();
  if (!code) return json ? NextResponse.json({ key: '' }) : new NextResponse(null, { status: 303, headers: { location: next } });
  const now = Date.now();
  wrong = wrong.filter((t) => now - t < 60_000);
  if (wrong.length >= MAX_WRONG) return back('wait');
  if (!sameString(normalizeCode(typed), normalizeCode(code))) {
    wrong.push(now);
    return back('wrong');
  }
  const key = await accessToken(code);
  if (json) return NextResponse.json({ key });
  const res = new NextResponse(null, { status: 303, headers: { location: next } });
  res.cookies.set(ACCESS_COOKIE, key, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: ACCESS_MAX_AGE });
  return res;
}
