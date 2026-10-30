import { NextResponse } from 'next/server';
import { ACCESS_COOKIE, ACCESS_MAX_AGE, accessCode, accessToken, normalizeCode, safeNext, sameString } from '@/access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** after 5 wrong codes in a minute, every attempt waits until the minute is over */
const MAX_WRONG = 5;
let wrong: number[] = [];

/** the unlock form posts here: a right code sets the cookie and goes on, a wrong one goes back */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const typed = String(form?.get('code') ?? '');
  const next = safeNext(String(form?.get('next') ?? ''));
  const back = (why: string) => new NextResponse(null, { status: 303, headers: { location: `/unlock?${why}=1&next=${encodeURIComponent(next)}` } });

  const code = accessCode();
  if (!code) return new NextResponse(null, { status: 303, headers: { location: next } });
  const now = Date.now();
  wrong = wrong.filter((t) => now - t < 60_000);
  if (wrong.length >= MAX_WRONG) return back('wait');
  if (!sameString(normalizeCode(typed), normalizeCode(code))) {
    wrong.push(now);
    return back('wrong');
  }
  const res = new NextResponse(null, { status: 303, headers: { location: next } });
  res.cookies.set(ACCESS_COOKIE, await accessToken(code), { httpOnly: true, sameSite: 'lax', path: '/', maxAge: ACCESS_MAX_AGE });
  return res;
}
