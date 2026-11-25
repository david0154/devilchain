/**
 * DevilWallet core — WebCrypto Ed25519, DevilChain signing rules, encrypted vault.
 *
 * Signing protocol (matches core/src/blockchain Transaction::compute_hash):
 *   message   = `${from}:${to}:${amount}:${gasFee}:${nonce}:${timestamp}`
 *   txHash    = hex(sha256(message))
 *   signature = ed25519-sign(seed, txHash)       <-- sign the HASH
 *
 * Stake / unstake / login sign their plain text messages directly.
 */

export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8545';
export const DECIMALS = 1_000_000;
export const MIN_GAS_FEE = 10_000;
export const MIN_STAKE = 100_000_000;

import nacl from 'tweetnacl';

const enc = new TextEncoder();

export const toHex = (buf: ArrayBuffer | Uint8Array): string =>
  [...new Uint8Array(buf as any)].map((b) => b.toString(16).padStart(2, '0')).join('');

export const fromHex = (hex: string): Uint8Array => {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
};

// TS 5.7+ types Uint8Array as Uint8Array<ArrayBufferLike>, which WebCrypto's
// BufferSource rejects. The bytes are always backed by a real ArrayBuffer.
const buf = (u: Uint8Array | ArrayBuffer): BufferSource => u as unknown as BufferSource;

export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', buf(enc.encode(text))));
}

export async function txHash(
  from: string, to: string, amount: number, gasFee: number, nonce: number, timestamp: number,
): Promise<string> {
  return sha256Hex(`${from}:${to}:${amount}:${gasFee}:${nonce}:${timestamp}`);
}

export async function addressFromPublicKey(publicKeyHex: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buf(fromHex(publicKeyHex)));
  return 'db1x' + toHex(digest).slice(0, 32);
}

/**
 * Ed25519 via tweetnacl (pure JS). WebCrypto only exposes Ed25519 in newer
 * Chromium builds, so this keeps the wallet working in every browser — the
 * seed → keypair derivation is identical either way.
 */
function keyPairFromSeed(seedHex: string) {
  const seed = fromHex(seedHex);
  if (seed.length !== 32) throw new Error('Seed must be 32 bytes (64 hex characters)');
  const kp = nacl.sign.keyPair.fromSeed(seed);
  return { publicKey: toHex(kp.publicKey), secretKey: kp.secretKey };
}

export async function publicKeyFromSeed(seedHex: string): Promise<string> {
  return keyPairFromSeed(seedHex).publicKey;
}

export async function signWithSeed(seedHex: string, message: string): Promise<string> {
  const { secretKey } = keyPairFromSeed(seedHex);
  return toHex(nacl.sign.detached(enc.encode(message), secretKey));
}

export function randomSeedHex(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return toHex(b);
}

// ── Encrypted local vault (PBKDF2-SHA256 → AES-GCM) ─────────────────────────

const VAULT_ITERATIONS = 150_000;

const b64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as any)));

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function vaultKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', buf(enc.encode(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: buf(salt), iterations: VAULT_ITERATIONS, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

export async function encryptSeed(seedHex: string, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await vaultKey(password, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(iv) }, key, buf(enc.encode(seedHex)));
  return JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct) });
}

export async function decryptSeed(blob: string, password: string): Promise<string> {
  const obj = JSON.parse(blob);
  const key = await vaultKey(password, unb64(obj.salt));
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: buf(unb64(obj.iv)) }, key, buf(unb64(obj.ct)),
  );
  return new TextDecoder().decode(pt);
}

// ── REST helpers (DevilChain envelope: {ok, data, error}) ───────────────────

async function unwrap(res: Response) {
  const body = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (body && typeof body === 'object' && 'ok' in body) {
    if (!body.ok) throw new Error(body.error || 'API error');
    return body.data;
  }
  return body;
}

// Follow the host the browser used (server IP / domain) when the bundled config
// still points at localhost — no rebuild needed when a node is deployed remotely.
function nodeBase(): string {
  if (typeof window === 'undefined') return API;
  try {
    const parsed = new URL(API);
    const loopback =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '0.0.0.0';
    const host = window.location.hostname;
    const pageIsLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (loopback && !pageIsLoopback) return `${parsed.protocol}//${host}:${parsed.port || 8545}`;
  } catch {
    /* fall back to the configured URL */
  }
  return API;
}

export async function apiGet<T = any>(path: string): Promise<T> {
  return unwrap(await fetch(`${nodeBase()}${path}`, { cache: 'no-store' })) as Promise<T>;
}

export async function apiPost<T = any>(path: string, body: any): Promise<T> {
  return unwrap(await fetch(`${nodeBase()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })) as Promise<T>;
}

export const dvc = (micro?: number | string): string =>
  (Number(micro ?? 0) / DECIMALS).toLocaleString(undefined, { maximumFractionDigits: 6 });

export const toMicro = (dvcAmount: string | number): number =>
  Math.round(Number(dvcAmount) * DECIMALS);
