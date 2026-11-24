import { createHash, createHmac, timingSafeEqual } from 'crypto';
import nacl from 'tweetnacl';
import { cookies } from 'next/headers';

/**
 * Wallet auth for DevilSocial.
 *
 * The wallet signs `login:{address}:{timestamp}` (the same message the node's
 * /api/auth/login verifies). The app checks the Ed25519 signature, derives the
 * db1x address from the public key, then issues an HMAC-signed session cookie.
 */

export const COOKIE = 'devilsocial_session';
const MAX_SKEW_SECS = 300;
const SESSION_TTL_SECS = 12 * 3600;

export type Session = { address: string; publicKey: string; exp: number };

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    // Local/test default — set SESSION_SECRET for anything public.
    return 'devilsocial-local-development-secret-change-me';
  }
  return s;
}

export function addressFromPublicKey(pkHex: string): string | null {
  try {
    const pk = Uint8Array.from(Buffer.from(pkHex, 'hex'));
    if (pk.length !== 32) return null;
    // sha256(pubkey), matching core: db1x + hex(sha256(pk))[..32]
    const digest = createHash('sha256').update(Buffer.from(pk)).digest('hex');
    return 'db1x' + digest.slice(0, 32);
  } catch {
    return null;
  }
}

export function verifyLogin(address: string, publicKey: string, signature: string, ts: number) {
  if (!/^db1x[0-9a-f]{32}$/.test(address || '')) return false;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(ts)) > MAX_SKEW_SECS) return false;
  const derived = addressFromPublicKey(publicKey);
  if (!derived || derived !== address) return false;

  try {
    const msg = new TextEncoder().encode(`login:${address}:${ts}`);
    const sig = Uint8Array.from(Buffer.from(signature, 'hex'));
    const pk = Uint8Array.from(Buffer.from(publicKey, 'hex'));
    return nacl.sign.detached.verify(msg, sig, pk);
  } catch {
    return false;
  }
}

export function signSession(session: Session): string {
  const payload = Buffer.from(JSON.stringify(session)).toString('base64url');
  const mac = createHmac('sha256', secret()).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}

export function readSession(token?: string | null): Session | null {
  if (!token) return null;
  const [payload, mac] = token.split('.');
  if (!payload || !mac) return null;

  const expected = createHmac('sha256', secret()).update(payload).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Session;
    if (!session.address || session.exp < Math.floor(Date.now() / 1000)) return null;
    return session;
  } catch {
    return null;
  }
}

/** Session for the current request (server components + route handlers). */
export function currentSession(): Session | null {
  return readSession(cookies().get(COOKIE)?.value);
}

export function sessionCookie(token: string, maxAge = SESSION_TTL_SECS) {
  return {
    name: COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}
