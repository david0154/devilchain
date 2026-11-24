'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  API, addressFromPublicKey, apiGet, apiPost, decryptSeed, dvc, publicKeyFromSeed,
  signWithSeed, toMicro,
} from '../../lib/wallet';
import { SCAN } from '../../lib/services';
import { otpauthUri, randomBase32Secret, totp, totpRemaining } from '../../lib/totp';
import QRCode from 'qrcode';

const VAULT_KEY = 'devilwallet_vault_v1';

type Key = { seed: string; pub: string; address: string };

export default function AdminPage() {
  const [hasVault, setHasVault] = useState(false);
  const [password, setPassword] = useState('');
  const [key, setKey] = useState<Key | null>(null);
  const [keyErr, setKeyErr] = useState('');

  const [treasury, setTreasury] = useState<any>(null);
  const [tokens, setTokens] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [txHash, setTxHash] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  // second factor
  const [totpCode, setTotpCode] = useState('');
  const [newSecret, setNewSecret] = useState('');
  const [enrolCode, setEnrolCode] = useState('');
  const [enrolMsg, setEnrolMsg] = useState('');
  const [qr, setQr] = useState('');
  const [twofa, setTwofa] = useState<{ enabled: boolean; source: string } | null>(null);
  // Admin area is developer-only: nothing treasury-related renders until the
  // node confirms the unlocked key with a signed challenge.
  const [adminVerified, setAdminVerified] = useState<boolean | null>(null);

  // withdraw form
  const [fund, setFund] = useState('dev');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('100');
  // token form
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [decimals, setDecimals] = useState('6');
  const [chain, setChain] = useState('DevilChain');
  const [contract, setContract] = useState('');

  useEffect(() => {
    setHasVault(!!localStorage.getItem(VAULT_KEY));
    apiGet('/api/admin/2fa').then(setTwofa).catch(() => {});
  }, []);

  const unlock = async () => {
    setKeyErr(''); setAdminVerified(null);
    try {
      const blob = localStorage.getItem(VAULT_KEY);
      if (!blob) throw new Error('No wallet on this device');
      const seed = await decryptSeed(blob, password);
      const pub = await publicKeyFromSeed(seed);
      const address = await addressFromPublicKey(pub);
      const ts = Math.floor(Date.now() / 1000);
      const sig = await signWithSeed(seed, `admin:check:${ts}`);
      const check: any = await apiPost('/api/admin/check', {
        timestamp: ts, public_key: pub, signature: sig,
      });
      setAdminVerified(check?.admin === true);
      setKey({ seed, pub, address });
      if (check?.admin === true) await refresh();
    } catch (e: any) {
      setKeyErr(e.message === 'Unsupported state or unable to authenticate data' ? 'Wrong password' : e.message);
    }
  };

  const isAdmin = !!key && adminVerified === true;

  const refresh = useCallback(async () => {
    try {
      setTreasury(await apiGet('/api/treasury'));
      const r: any = await apiGet('/api/tokens').catch(() => ({ tokens: [] }));
      setTokens(r.tokens ?? []);
    } catch (e: any) {
      setErr(e.message);
    }
  }, []);

  const withdraw = async () => {
    if (!key) return;
    setBusy('withdraw');
    setErr(''); setMsg('');
    try {
      const micro = toMicro(amount);
      const ts = Math.floor(Date.now() / 1000);
      const sig = await signWithSeed(key.seed, `admin:withdraw:${fund}:${to}:${micro}:${ts}`);
      const res: any = await apiPost('/api/admin/withdraw', {
        fund, to: to.trim(), amount: micro, timestamp: ts,
        totp: totpCode.trim() || undefined,
        public_key: key.pub, signature: sig,
      });
      setMsg(`Transfer successful — ${dvc(res.amount)} DVC sent to ${res.to} · gas ${dvc(res.gas_fee)} DVC`);
      setTxHash(res.tx_hash || '');
      setTo('');
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(''); }
  };

  const listToken = async () => {
    if (!key) return;
    setBusy('token');
    setErr(''); setMsg('');
    try {
      const sym = symbol.trim().toUpperCase();
      const ts = Math.floor(Date.now() / 1000);
      const sig = await signWithSeed(key.seed, `admin:token:${sym}:${ts}`);
      await apiPost('/api/admin/token', {
        symbol: sym, name: name.trim() || sym, decimals: Number(decimals) || 6,
        chain: chain.trim() || 'DevilChain', contract: contract.trim(),
        timestamp: ts, totp: totpCode.trim() || undefined,
        public_key: key.pub, signature: sig,
      });
      setMsg(`${sym} listed`);
      setSymbol(''); setName(''); setContract('');
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(''); }
  };

  const refreshTwofa = async () => {
    try { setTwofa(await apiGet('/api/admin/2fa')); } catch {}
  };

  /** Save the secret on the node (no .env editing, no restart) and enable 2FA. */
  const enable2fa = async () => {
    if (!key || !newSecret) return;
    setBusy('enrol'); setErr(''); setMsg('');
    try {
      const ts = Math.floor(Date.now() / 1000);
      const sig = await signWithSeed(key.seed, `admin:2fa:enroll:${newSecret}:${ts}`);
      await apiPost('/api/admin/2fa/enroll', {
        secret: newSecret, code: enrolCode, timestamp: ts,
        public_key: key.pub, signature: sig,
      });
      setNewSecret(''); setQr(''); setEnrolCode(''); setEnrolMsg('');
      setMsg('2FA enabled on the node — the secret is stored server-side and is no longer shown.');
      await refreshTwofa();
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(''); }
  };

  const disable2fa = async () => {
    if (!key) return;
    setBusy('disable'); setErr(''); setMsg('');
    try {
      const ts = Math.floor(Date.now() / 1000);
      const sig = await signWithSeed(key.seed, `admin:2fa:disable:${ts}`);
      const r: any = await apiPost('/api/admin/2fa/disable', {
        code: totpCode, timestamp: ts, public_key: key.pub, signature: sig,
      });
      setMsg(r.message ?? '2FA disabled');
      setTotpCode('');
      await refreshTwofa();
      await refresh();
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(''); }
  };

  const funds: [string, string][] = treasury ? [
    ['dev', `Developer fund — ${dvc(treasury.dev)} DVC`],
    ['marketing', `Marketing fund — ${dvc(treasury.marketing)} DVC`],
    ['liquidity', `Liquidity vault — ${dvc(treasury.liquidity)} DVC`],
    ['dao', `DAO treasury — ${dvc(treasury.dao)} DVC`],
  ] : [];

  // Operator-only gate: the public never sees a treasury screen — just a
  // neutral operator sign-in, and only after the node verifies the key.
  if (!isAdmin) {
    return (
      <main className="min-h-screen bg-[#0D0D0D] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#141414] border border-[#330000] rounded-3xl p-7 space-y-3">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-11 h-11 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-lg text-[#CC0000]">Operator access</h1>
              <p className="text-white/35 text-xs">Developer sign-in for this DevilChain node</p>
            </div>
          </div>
          {!key ? (
            hasVault ? (
              <div className="flex gap-2">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && unlock()}
                  placeholder="Operator wallet password"
                  className="flex-1 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm focus:border-[#CC0000] focus:outline-none"
                />
                <button onClick={unlock} disabled={!password || !!busy}
                  className="bg-[#CC0000] px-4 rounded-xl text-sm font-bold disabled:opacity-50">
                  {busy || 'Sign in'}
                </button>
              </div>
            ) : (
              <a href="/" className="inline-block bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold">Create a wallet first</a>
            )
          ) : (
            <p className="text-yellow-400/80 text-xs">
              This wallet is not authorized for operator access. Sign in with the wallet whose public
              key is configured as <code className="text-white/60">DEV_ADMIN_PUBKEY</code> on this node.
            </p>
          )}
          {keyErr && <p className="text-red-400 text-xs">{keyErr}</p>}
          <a href="/" className="inline-block text-white/30 text-xs hover:text-white/60">Back to DevilWallet</a>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000]">Protocol treasury & listings</h1>
              <p className="text-white/30 text-xs">Developer-controlled funds, coin listings, swaps</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a href="/" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Wallet</a>
            <a href="/nft" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">NFT</a>
            <a href="/bridge" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Bridge</a>
            <a href="/ai" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">AI Guard</a>
          </div>
        </header>

        {/* Admin unlock */}
        {!key && (
          <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-2">
            <h2 className="font-bold text-sm">Unlock the admin wallet</h2>
            <p className="text-white/35 text-xs">
              Only the key configured as <code className="text-white/50">DEV_ADMIN_PUBKEY</code> on the node can
              move funds or list coins. Unlock your vault to sign those actions locally.
            </p>
            {hasVault ? (
              <div className="flex gap-2">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && unlock()}
                  placeholder="Wallet password"
                  className="flex-1 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm focus:border-[#CC0000] focus:outline-none"
                />
                <button onClick={unlock} disabled={!password} className="bg-[#CC0000] px-4 rounded-xl text-sm font-bold disabled:opacity-50">
                  Unlock
                </button>
              </div>
            ) : (
              <a href="/" className="inline-block bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold">Create a wallet first</a>
            )}
            {keyErr && <p className="text-red-400 text-xs">{keyErr}</p>}
          </section>
        )}

        {key && (
          <section className={`rounded-2xl p-5 border space-y-2 ${isAdmin ? 'bg-[#0f1a0f] border-green-900' : 'bg-[#1a1200] border-yellow-900'}`}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-white/40">Signing key</p>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${isAdmin ? 'bg-green-900/60 text-green-300' : 'bg-yellow-900/60 text-yellow-300'}`}>
                {isAdmin ? 'NODE ADMIN' : 'NOT THE ADMIN'}
              </span>
            </div>
            {/* Only a fingerprint is shown — the full key never needs to be on screen. */}
            <p className="text-xs font-mono break-all text-white/70">
              {key.pub.slice(0, 8)}…{key.pub.slice(-8)}
            </p>
            <p className="text-white/30 text-[11px] font-mono break-all">
              address: {key.address.slice(0, 10)}…{key.address.slice(-6)}
            </p>
            <p className={`text-xs ${isAdmin ? 'text-green-400' : 'text-yellow-400'}`}>
              {isAdmin
                ? 'This wallet matches DEV_ADMIN_PUBKEY on the node — treasury actions are enabled.'
                : 'This wallet is not the node admin, so withdrawals and listings are refused by the node. Unlock the wallet whose public key is set as DEV_ADMIN_PUBKEY, or ask the operator to set it.'}
            </p>
            {!isAdmin && (
              <div className="text-[11px] text-yellow-200/70 space-y-1">
                <p>Why this happens: the browser vault on this device holds a different key. It is not a node or password bug.</p>
                <p>
                  <a className="underline" href="/network">Network &amp; admin settings</a> ·
                  {' '}<a className="underline" href="http://localhost:3000/docs">Docs</a>
                </p>
              </div>
            )}
          </section>
        )}

        {msg && (
          <div className="bg-green-950/60 border border-green-800 text-green-300 rounded-xl px-4 py-3 text-xs space-y-1">
            <p className="font-bold">✓ {msg}</p>
            {txHash && (
              <p className="break-all">
                tx hash: <span className="font-mono">{txHash}</span>{' '}
                <a className="underline text-green-200" href={`${SCAN}/tx/${txHash}`} target="_blank" rel="noreferrer">
                  view in DevilScan →
                </a>
              </p>
            )}
          </div>
        )}
        {err && <div className="bg-red-950/60 border border-red-800 text-red-300 rounded-xl px-4 py-3 text-xs">{err}</div>}

        {isAdmin && (
          <>
        {/* Funds */}
        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
          <h2 className="font-bold text-sm">Fund balances</h2>
          {!treasury && <p className="text-white/30 text-xs mt-2">Loading…</p>}
          {treasury && (
            <div className="grid sm:grid-cols-2 gap-3 mt-3 text-xs">
              {[
                ['Developer fund', treasury.dev, treasury.dev_wallet],
                ['Marketing fund', treasury.marketing, treasury.marketing_wallet],
                ['Liquidity vault', treasury.liquidity, treasury.liquidity_vault],
                ['DAO treasury', treasury.dao, treasury.dao_wallet],
                ['Burn address', treasury.burn, '—'],
                ['Mining pool', treasury.mining_pool, '—'],
              ].map(([label, value, addr]: any) => (
                <div key={label} className="bg-[#1d1d1d] border border-[#2a0000] rounded-xl p-3">
                  <p className="text-white/40">{label}</p>
                  <p className="text-white font-bold text-base mt-1">{dvc(value)} DVC</p>
                  {addr !== '—' && <p className="text-white/25 font-mono text-[10px] mt-1 break-all">{addr}</p>}
                </div>
              ))}
            </div>
          )}
          {treasury && (
            <p className="text-white/30 text-[11px] mt-3">
              Fee split — miner {treasury.fee_split?.miner}% · dev {treasury.fee_split?.dev}% ·
              burn {treasury.fee_split?.burn}% · liquidity {treasury.fee_split?.liquidity}% ·
              marketing {treasury.fee_split?.marketing}% · network: {treasury.network_mode}
            </p>
          )}
          <button onClick={refresh} className="mt-3 text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Refresh</button>
        </section>

        {treasury && !treasury.admin_configured && (
          <section className="bg-[#1a1200] border border-yellow-900 rounded-2xl p-4 text-xs text-yellow-300/90">
            <p className="font-bold">Admin API is disabled on this node</p>
            <p className="mt-1 text-yellow-300/70">
              No <code>DEV_ADMIN_PUBKEY</code> is configured, so nobody — not even a correct password — can
              move treasury funds. Add your wallet&apos;s public key to <code>docker/.env</code> and restart the node:
            </p>
            <pre className="mt-2 bg-black/40 rounded-lg p-2 text-[11px] overflow-x-auto">DEV_ADMIN_PUBKEY=&lt;your 64-hex public key&gt;</pre>
            {key && <p className="mt-2 font-mono text-[11px] text-yellow-200/80">your key: {key.pub.slice(0, 8)}…{key.pub.slice(-8)}</p>}
          </section>
        )}

        {/* Withdraw */}
        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">Move protocol funds</h2>
          <p className="text-white/35 text-xs">
            Pay server costs from the developer fund, or fund marketing/liquidity. Each action is
            Ed25519-signed by the admin key.
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <select value={fund} onChange={(e) => setFund(e.target.value)} className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm">
              {funds.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount (DVC)" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm" />
            <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="Destination db1x… address" className="sm:col-span-2 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm font-mono" />
          </div>
          {treasury?.totp_required && (
            <div className="bg-[#1d1d1d] border border-[#330000] rounded-xl p-3">
              <label className="text-white/40 text-xs">Authenticator code (2FA required by the node)</label>
              <input
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                placeholder="123456"
                className="w-full mt-1 bg-[#111] border border-[#330000] rounded-lg px-3 py-2 text-sm tracking-[0.3em] font-mono focus:border-[#CC0000] focus:outline-none"
              />
            </div>
          )}

          <button onClick={withdraw} disabled={!key || !isAdmin || !to || busy === 'withdraw' || (treasury?.totp_required && totpCode.length !== 6)} className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            {busy === 'withdraw' ? 'Signing…' : 'Sign & transfer'}
          </button>
        </section>

        {/* Token registry */}
        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">Listed coins / tokens</h2>
          <p className="text-white/35 text-xs">
            The registry is the source exchanges and swaps read (<code className="text-white/50">GET /api/tokens</code>).
            Only the admin key can add listings.
          </p>
          <div className="grid sm:grid-cols-2 gap-3">
            <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="SYMBOL" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm" />
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Token name" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm" />
            <input value={decimals} onChange={(e) => setDecimals(e.target.value)} placeholder="Decimals" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm" />
            <input value={chain} onChange={(e) => setChain(e.target.value)} placeholder="Chain" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm" />
            <input value={contract} onChange={(e) => setContract(e.target.value)} placeholder="Contract / mint (optional)" className="sm:col-span-2 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm font-mono" />
          </div>
          <button onClick={listToken} disabled={!key || !isAdmin || !symbol || busy === 'token'} className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            {busy === 'token' ? 'Signing…' : 'Sign & list token'}
          </button>

          <div className="mt-2 space-y-2">
            {tokens.length === 0 && <p className="text-white/25 text-xs">No tokens listed yet.</p>}
            {tokens.map((t) => (
              <div key={t.symbol} className="bg-[#1d1d1d] border border-[#2a0000] rounded-xl px-3 py-2 text-xs flex justify-between gap-3">
                <div>
                  <p className="font-bold">{t.symbol} <span className="text-white/40 font-normal">{t.name}</span></p>
                  <p className="text-white/25">{t.chain} · {t.decimals} decimals {t.contract && `· ${t.contract}`}</p>
                </div>
                <span className="text-green-400 self-center">{t.status}</span>
              </div>
            ))}
          </div>
          <p className="text-white/20 text-[11px]">API: {API}/api/tokens</p>
        </section>

        {/* 2FA — after enrolment only the code is requested */}
        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">Two-factor authentication (TOTP)</h2>

          {twofa?.enabled ? (
            <>
              <p className="text-xs text-green-400">
                2FA is enabled on this node ({twofa.source === 'node' ? 'secret stored on the node' : 'secret from ADMIN_TOTP_SECRET'}).
              </p>
              <p className="text-white/35 text-xs">
                Enter the 6-digit code from your authenticator. The secret is stored on the node and is never
                shown again. To rotate it, enter a code and press Disable 2FA, then set it up again.
              </p>
              {isAdmin ? (
                <div className="flex flex-wrap items-center gap-2 bg-[#1d1d1d] border border-[#330000] rounded-xl p-3">
                  <input
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    inputMode="numeric"
                    placeholder="6-digit code"
                    className="w-36 bg-[#111] border border-[#330000] rounded-lg px-3 py-2 text-sm tracking-[0.3em] font-mono"
                  />
                  {twofa.source === 'node' && (
                    <button
                      onClick={disable2fa}
                      disabled={totpCode.length !== 6 || busy === 'disable'}
                      className="text-xs text-red-400 underline disabled:opacity-40"
                    >
                      {busy === 'disable' ? 'Disabling…' : 'Disable 2FA'}
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-white/30 text-xs">Unlock the admin wallet to manage 2FA.</p>
              )}
            </>
          ) : (
            <>
              <p className="text-white/35 text-xs">
                No 2FA yet. Generate a secret, scan the QR with Google Authenticator / Authy, then confirm a code —
                the secret is saved on the node automatically (no .env editing, no restart).
              </p>
              {!newSecret ? (
                <button
                  onClick={async () => {
                    const secret = randomBase32Secret();
                    setNewSecret(secret);
                    setEnrolCode('');
                    setEnrolMsg('');
                    try {
                      setQr(await QRCode.toDataURL(otpauthUri(secret, key?.address ?? 'admin'), {
                        margin: 1, width: 220, color: { dark: '#000000', light: '#ffffff' },
                      }));
                    } catch {
                      setQr('');
                    }
                  }}
                  disabled={!isAdmin}
                  className="bg-[#1d1d1d] border border-[#330000] px-4 py-2 rounded-xl text-sm font-bold hover:border-[#CC0000] disabled:opacity-40"
                >
                  Set up 2FA
                </button>
              ) : (
                <div className="space-y-3">
                  <div className="bg-[#0d0d0d] border border-[#330000] rounded-xl p-3">
                    <p className="text-white/40 text-[11px] mb-2">Scan with your authenticator app</p>
                    {qr ? (
                      <img src={qr} alt="TOTP QR code" className="w-[220px] h-[220px] rounded-lg bg-white p-1" />
                    ) : (
                      <p className="text-white/30 text-[11px]">QR unavailable — enter the secret manually.</p>
                    )}
                    <p className="text-white/40 text-[11px] mt-3">Manual entry key:</p>
                    <p className="font-mono text-sm text-green-400 break-all mt-1">{newSecret}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      value={enrolCode}
                      onChange={(e) => setEnrolCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Code from the app"
                      inputMode="numeric"
                      className="w-48 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm tracking-[0.2em] font-mono"
                    />
                    <button
                      onClick={enable2fa}
                      disabled={enrolCode.length !== 6 || busy === 'enrol'}
                      className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40"
                    >
                      {busy === 'enrol' ? 'Saving…' : 'Enable 2FA on the node'}
                    </button>
                    <button onClick={() => { setNewSecret(''); setQr(''); setEnrolMsg(''); }} className="text-xs text-white/40 underline">
                      Cancel
                    </button>
                  </div>
                  <p className="text-white/30 text-[11px]">Codes refresh every 30 s (next in {totpRemaining()} s).</p>
                  {enrolMsg && <p className="text-xs text-green-400">{enrolMsg}</p>}
                  {err && <p className="text-xs text-red-400">{err}</p>}
                </div>
              )}
            </>
          )}
        </section>
          </>
        )}
      </div>
    </main>
  );
}
