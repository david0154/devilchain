/**
 * DevilChain JavaScript SDK
 * Connect to DevilChain Network from web apps, Node 20+ or Bun.
 *
 * Amounts on the wire are integers in µDVC (1 DVC = 1_000_000 µDVC).
 *
 * Signed transfers use Ed25519 via WebCrypto (no dependencies):
 *
 *   message   = `${from}:${to}:${amount}:${gasFee}:${nonce}:${timestamp}`
 *   txHash    = hex(sha256(message))
 *   signature = ed25519-sign(privateKey, txHash)   <-- sign the HASH
 */

const API_BASE = process.env.DEVILCHAIN_API || "http://localhost:8545";

export const DECIMALS = 1_000_000;
export const MIN_GAS_FEE = 10_000;

async function fetchAPI(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  if (!res.ok) throw new Error(`DevilChain API error: ${res.status}`);
  const body = await res.json();
  if (body && body.ok === false) throw new Error(body.error || "DevilChain API error");
  return body;
}

const enc = new TextEncoder();

const toHex = (buf) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

const fromHex = (hex) => {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
};

export async function sha256Hex(text) {
  return toHex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

/** The exact string a client signs (also returned as tx_hash by /api/send). */
export async function transactionHash(from, to, amount, gasFee, nonce, timestamp) {
  return sha256Hex(`${from}:${to}:${amount}:${gasFee}:${nonce}:${timestamp}`);
}

/** address = 'db1x' + hex(sha256(publicKey))[0..32] */
export async function addressFromPublicKey(publicKeyHex) {
  const digest = await crypto.subtle.digest("SHA-256", fromHex(publicKeyHex));
  return "db1x" + toHex(digest).slice(0, 32);
}

// PKCS#8 header for a raw 32-byte Ed25519 seed
const PKCS8_PREFIX = "302e020100300506032b657004220420";

async function importPrivateKey(seedHex, extractable = false) {
  const seed = fromHex(seedHex);
  if (seed.length !== 32) throw new Error("Ed25519 private key must be 32 bytes (64 hex chars)");
  const pkcs8 = fromHex(PKCS8_PREFIX + toHex(seed));
  return crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, extractable, ["sign"]);
}

/** Public key (hex, 32 bytes) for a 32-byte Ed25519 seed in hex. */
export async function publicKeyFromPrivateKey(seedHex) {
  const jwk = await crypto.subtle.exportKey("jwk", await importPrivateKey(seedHex, true));
  return b64urlToHex(jwk.x);
}

const b64urlToHex = (s) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return [...bin].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
};

/**
 * Build a signed /api/send body.
 * @param {object} opts
 * @param {string} opts.privateKeyHex  32-byte Ed25519 seed (hex)
 * @param {string} opts.to             recipient address
 * @param {number} opts.amount         µDVC (integer)
 * @param {number} [opts.gasFee]       µDVC (defaults to 0.30% of amount, min 10_000)
 * @param {number} [opts.nonce]        fetched from the node when omitted
 * @param {number} [opts.timestamp]    unix seconds (must be within ±600 s)
 * @param {string} [opts.txType]       Transfer | DexSwap | NftSale | Contract
 */
export async function signTransfer(opts) {
  const { privateKeyHex, to, txType = "Transfer", data = null } = opts;
  const amount = Math.trunc(opts.amount);
  const key = await importPrivateKey(privateKeyHex);
  const publicKey = await publicKeyFromPrivateKey(privateKeyHex);
  const from = await addressFromPublicKey(publicKey);

  const gasFee = opts.gasFee != null
    ? Math.trunc(opts.gasFee)
    : Math.max(Math.floor((amount * 30) / 10_000), MIN_GAS_FEE);

  let nonce = opts.nonce;
  if (nonce == null) {
    const wallet = await fetchAPI(`/api/wallet/${from}`);
    nonce = wallet?.data?.nonce ?? 0;
  }
  const timestamp = opts.timestamp ?? Math.floor(Date.now() / 1000);

  const txHash = await transactionHash(from, to, amount, gasFee, nonce, timestamp);
  const signature = toHex(await crypto.subtle.sign("Ed25519", key, enc.encode(txHash)));

  return {
    from, to, amount, gas_fee: gasFee, nonce, timestamp,
    tx_type: txType, data, public_key: publicKey, signature,
  };
}

/** Sign and submit `amountDvc` DVC (number, e.g. 1.5). */
export async function sendDvc(opts) {
  const amount = Math.round(opts.amountDvc * DECIMALS);
  const tx = await signTransfer({ ...opts, amount });
  return sendTransaction(tx);
}

/** Get latest block */
export async function getLatestBlock() {
  return fetchAPI("/api/block/latest");
}

/** Get block by height */
export async function getBlock(height) {
  return fetchAPI(`/api/block/${height}`);
}

/** Get transaction by hash */
export async function getTransaction(hash) {
  return fetchAPI(`/api/tx/${hash}`);
}

/** Get wallet balance (µDVC integers) */
export async function getWallet(address) {
  return fetchAPI(`/api/wallet/${address}`);
}

/** Post an already-signed transaction (see signTransfer) */
export async function sendTransaction(tx) {
  return fetchAPI("/api/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(tx),
  });
}

/** Testnet faucet — 100 DVC, unsigned */
export async function faucet(address) {
  return fetchAPI("/api/faucet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
  });
}

/** Stake µDVC (min 100 DVC = 100_000_000) */
export async function stake(privateKeyHex, amount) {
  const publicKey = await publicKeyFromPrivateKey(privateKeyHex);
  const address = await addressFromPublicKey(publicKey);
  const key = await importPrivateKey(privateKeyHex);
  const signature = toHex(
    await crypto.subtle.sign("Ed25519", key, enc.encode(`stake:${address}:${amount}`))
  );
  return fetchAPI("/api/stake", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, amount, public_key: publicKey, signature }),
  });
}

/** Get network status */
export async function getStatus() {
  return fetchAPI("/api/status");
}

export default {
  getLatestBlock, getBlock, getTransaction, getWallet, sendTransaction,
  signTransfer, sendDvc, faucet, stake, getStatus,
  transactionHash, addressFromPublicKey, publicKeyFromPrivateKey,
};
