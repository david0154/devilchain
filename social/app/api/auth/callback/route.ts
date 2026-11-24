import { NextResponse } from 'next/server';
import { signSession, sessionCookie, verifyLogin } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/auth/callback?address=..&pk=..&ts=..&sig=..
 * The wallet redirects the browser here after signing the login message.
 * Verification happens on this origin, so the session cookie is first-party.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  // Behind Docker the Node server reports 0.0.0.0 as its origin; rebuild the
  // public origin from the request's Host header so redirects stay usable.
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host;
  const proto = req.headers.get('x-forwarded-proto') || 'http';
  const origin = `${proto}://${host}`;
  const address = url.searchParams.get('address') ?? '';
  const publicKey = url.searchParams.get('pk') ?? '';
  const ts = Number(url.searchParams.get('ts') ?? 0);
  const signature = url.searchParams.get('sig') ?? '';

  if (!verifyLogin(address, publicKey, signature, ts)) {
    return NextResponse.redirect(`${origin}/?login=failed`);
  }

  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const token = signSession({ address, publicKey, exp });

  const res = NextResponse.redirect(`${origin}/?login=ok`);
  const cookie = sessionCookie(token);
  res.cookies.set(cookie.name, cookie.value, cookie);
  return res;
}
