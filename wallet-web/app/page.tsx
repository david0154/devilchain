'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  API, DECIMALS, MIN_GAS_FEE, MIN_STAKE,
  addressFromPublicKey, apiGet, apiPost, decryptSeed, dvc, encryptSeed,
  publicKeyFromSeed, randomSeedHex, signWithSeed, toMicro, txHash,
} from '../lib/wallet';
import { AI, SCAN, aiBase } from '../lib/services';

const VAULT_KEY = 'devilwallet_vault_v1';
const ADDR_KEY = 'devilwallet_addr';

type Tab = 'wallet' | 'send' | 'validator' | 'activity';

export default function WalletPage() {
  const [vault, setVault]     = useState<string | null>(null);
  const [seed, setSeed]       = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [addr, setAddr]       = useState('');
  const [pub, setPub]         = useState('');
  const [info, setInfo]       = useState<any>(null);
  const [tab, setTab]         = useState<Tab>('wallet');
  const [error, setError]     = useState('');
  const [busy, setBusy]       = useState('');
  const [toast, setToast]     = useState('');
  const [lastTx, setLastTx]   = useState('');
  const [trust, setTrust]     = useState<any>(null);

  // onboarding
  const [mode, setMode]           = useState<'create' | 'import'>('create');
  const [newSeed, setNewSeed]     = useState('');
  const [importText, setImportText] = useState('');

  // forms
  const [to, setTo]               = useState('');
  const [amount, setAmount]       = useState('1');
  const [stakeAmount, setStakeAmount] = useState('100');
  const [validator, setValidator] = useState<any>(null);
  const [showSeed, setShowSeed]   = useState(false);
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    const saved = localStorage.getItem(VAULT_KEY);
    if (saved) setVault(saved);
  }, []);

  const refresh = useCallback(async (address: string) => {
    if (!address) return;
    try {
      setInfo(await apiGet(`/api/wallet/${address}`));
      setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (!addr) return;
    refresh(addr);
    const t = setInterval(() => refresh(addr), 5000);
    return () => clearInterval(t);
  }, [addr, refresh]);

  useEffect(() => {
    if (!addr) { setTrust(null); return; }
    fetch(`${aiBase()}/trust/${addr}`)
      .then((r) => r.json())
      .then(setTrust)
      .catch(() => setTrust(null));
  }, [addr]);

  const unlockWith = useCallback(async (seedHex: string) => {
    const pk = await publicKeyFromSeed(seedHex);
    const a = await addressFromPublicKey(pk);
    setSeed(seedHex); setPub(pk); setAddr(a);
    localStorage.setItem(ADDR_KEY, a);
    await refresh(a);
  }, [refresh]);

  const saveVault = async (seedHex: string) => {
    if (password.length < 6) { setError('Password must be at least 6 characters'); return; }
    try {
      setBusy('Saving vault…');
      const blob = await encryptSeed(seedHex, password);
      localStorage.setItem(VAULT_KEY, blob);
      setVault(blob);
      await unlockWith(seedHex);
      setPassword('');
      setToast('Wallet ready — recovery seed encrypted locally');
    } catch (e: any) {
      setError(e.message);
    } finally { setBusy(''); }
  };

  const unlock = async () => {
    if (!vault) return;
    try {
      setBusy('Unlocking…');
      const seedHex = await decryptSeed(vault, password);
      await unlockWith(seedHex);
      setPassword(''); setError('');
      setToast('Wallet unlocked');
    } catch {
      setError('Wrong password');
    } finally { setBusy(''); }
  };

  const lock = () => {
    setSeed(null); setPub(''); setAddr(''); setInfo(null);
    setValidator(null); setShowSeed(false); setToast('');
  };

  const reset = () => {
    if (!confirm('Delete the wallet from this browser? Make sure you saved the recovery seed.')) return;
    localStorage.removeItem(VAULT_KEY);
    localStorage.removeItem(ADDR_KEY);
    setVault(null); lock(); setPassword('');
  };

  const faucet = async () => {
    try {
      setBusy('Requesting faucet…');
      const r = await apiPost('/api/faucet', { address: addr });
      setToast(`Faucet sent ${dvc(r.amount)} DVC`);
      await refresh(addr);
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  };

  const waitForTx = async (hash: string) => {
    for (let i = 0; i < 20; i++) {
      try {
        await apiGet(`/api/tx/${hash}`);
        return true;
      } catch { await new Promise((r) => setTimeout(r, 1500)); }
    }
    return false;
  };

  const send = async () => {
    if (!seed) return;
    setError(''); setToast('');
    const micro = toMicro(amount);
    if (!to.startsWith('db1x')) { setError('Recipient must start with db1x'); return; }
    if (!micro || micro <= 0) { setError('Amount must be greater than 0'); return; }
    try {
      setBusy('Signing & broadcasting…');
      const nonce = info?.nonce ?? 0;
      const fee = Math.max(Math.floor((micro * 30) / 10_000), MIN_GAS_FEE);
      const ts = Math.floor(Date.now() / 1000);
      const digest = await txHash(addr, to, micro, fee, nonce, ts);
      const signature = await signWithSeed(seed, digest);
      const r = await apiPost('/api/send', {
        from: addr, to, amount: micro, gas_fee: fee, nonce, timestamp: ts,
        public_key: pub, signature,
      });
      setLastTx(r.tx_hash);
      setToast(`Transaction accepted: ${r.tx_hash.slice(0, 18)}… waiting for a block`);
      const mined = await waitForTx(r.tx_hash);
      setToast(mined ? `Confirmed on-chain: ${r.tx_hash.slice(0, 18)}…` : 'Still pending — refresh in a moment');
      setTo(''); setAmount('1');
      await refresh(addr);
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  };

  const stake = async () => {
    if (!seed) return;
    setError(''); setToast('');
    const micro = toMicro(stakeAmount);
    if (micro < MIN_STAKE) { setError(`Minimum stake is ${dvc(MIN_STAKE)} DVC`); return; }
    try {
      setBusy('Signing stake…');
      const signature = await signWithSeed(seed, `stake:${addr}:${micro}`);
      await apiPost('/api/stake', { address: addr, amount: micro, public_key: pub, signature });
      setToast(`Staked ${dvc(micro)} DVC — validator registered`);
      await refresh(addr);
      await validatorLogin();
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  };

  const unstake = async () => {
    if (!seed) return;
    setError(''); setToast('');
    const micro = toMicro(stakeAmount);
    try {
      setBusy('Signing unstake…');
      const signature = await signWithSeed(seed, `unstake:${addr}:${micro}`);
      await apiPost('/api/unstake', { address: addr, amount: micro, public_key: pub, signature });
      setToast(`Unstaked ${dvc(micro)} DVC`);
      await refresh(addr);
      await validatorLogin();
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  };

  const validatorLogin = async () => {
    if (!seed) return;
    try {
      setBusy('Verifying validator session…');
      const ts = Math.floor(Date.now() / 1000);
      const signature = await signWithSeed(seed, `login:${addr}:${ts}`);
      const r = await apiPost('/api/auth/login', {
        address: addr, public_key: pub, signature, timestamp: ts,
      });
      setValidator(r);
      setToast(r.is_validator ? 'Validator session active' : 'Wallet verified — stake 100 DVC to become a validator');
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  };

  // ── Onboarding ───────────────────────────────────────────────────────────
  if (!seed) {
    return (
      <main className="min-h-screen bg-[#0D0D0D] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#141414] border border-[#330000] rounded-3xl p-7">
          <div className="flex items-center gap-3 mb-6">
            <img src="/devilwallet_logo.png" alt="DevilWallet" className="w-12 h-12 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-xl text-[#CC0000]">DevilWallet</h1>
              <p className="text-white/40 text-xs">Self-custody · Ed25519 · DevilChain</p>
            </div>
          </div>

          {vault ? (
            <>
              <p className="text-white/50 text-sm mb-4">This browser already holds an encrypted wallet.</p>
              <input
                type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && unlock()}
                placeholder="Wallet password"
                className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-4 py-3 text-sm mb-3 focus:border-[#CC0000] focus:outline-none"
              />
              <button onClick={unlock} disabled={!!busy}
                className="w-full bg-[#CC0000] hover:bg-[#990000] rounded-xl py-3 font-bold text-sm disabled:opacity-50">
                {busy || 'Unlock wallet'}
              </button>
              <button onClick={reset} className="w-full mt-3 text-white/30 text-xs hover:text-white/60">
                Delete wallet from this browser
              </button>
            </>
          ) : (
            <>
              <div className="flex gap-2 mb-4">
                {(['create', 'import'] as const).map((m) => (
                  <button key={m} onClick={() => { setMode(m); setError(''); }}
                    className={`flex-1 py-2 rounded-xl text-xs font-bold ${mode === m ? 'bg-[#CC0000]' : 'bg-[#1d1d1d] text-white/50'}`}>
                    {m === 'create' ? 'Create wallet' : 'Import seed'}
                  </button>
                ))}
              </div>

              {mode === 'create' ? (
                <>
                  {!newSeed ? (
                    <button onClick={() => setNewSeed(randomSeedHex())}
                      className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl py-3 text-sm font-bold hover:border-[#CC0000]">
                      Generate Ed25519 keypair
                    </button>
                  ) : (
                    <div className="mb-3">
                      <p className="text-yellow-400 text-xs mb-2">Save this recovery seed — it is the only way back in:</p>
                      <code className="block break-all bg-[#0a0a0a] border border-[#330000] rounded-xl p-3 text-[11px] text-green-400 font-mono">
                        {newSeed}
                      </code>
                    </div>
                  )}
                  <input
                    type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choose a wallet password (min 6 chars)"
                    className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-4 py-3 text-sm mt-3 mb-3 focus:border-[#CC0000] focus:outline-none"
                  />
                  <button onClick={() => saveVault(newSeed)} disabled={!newSeed || !!busy}
                    className="w-full bg-[#CC0000] hover:bg-[#990000] rounded-xl py-3 font-bold text-sm disabled:opacity-40">
                    {busy || 'Save & open wallet'}
                  </button>
                </>
              ) : (
                <>
                  <textarea
                    value={importText} onChange={(e) => setImportText(e.target.value.trim())}
                    rows={3} placeholder="64-character hex Ed25519 seed"
                    className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-4 py-3 text-xs font-mono mb-3 focus:border-[#CC0000] focus:outline-none"
                  />
                  <input
                    type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                    placeholder="Choose a wallet password (min 6 chars)"
                    className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-4 py-3 text-sm mb-3 focus:border-[#CC0000] focus:outline-none"
                  />
                  <button onClick={() => saveVault(importText)} disabled={!importText || !!busy}
                    className="w-full bg-[#CC0000] hover:bg-[#990000] rounded-xl py-3 font-bold text-sm disabled:opacity-40">
                    {busy || 'Import & open wallet'}
                  </button>
                </>
              )}
            </>
          )}

          {error && <p className="text-red-400 text-xs mt-4 break-words">{error}</p>}
          <p className="text-white/25 text-[11px] mt-5 leading-relaxed">
            Keys never leave this browser. The seed is encrypted with your password (PBKDF2 + AES-GCM)
            and only signatures are sent to the node at {API}.
          </p>
        </div>
      </main>
    );
  }

  // ── Wallet ───────────────────────────────────────────────────────────────
  const balance = info?.balance ?? 0;
  const staked  = info?.staked ?? 0;

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white">
      <header className="bg-[#111] border-b border-[#CC0000]/40 sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-5 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="DevilChain" className="w-8 h-8 rounded-lg object-cover" />
            <div>
              <p className="font-black text-[#CC0000] leading-tight">DevilWallet</p>
              <p className="text-white/30 text-[11px]">DevilChain · DVC</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a href="/nft" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">NFT</a>
            <a href="/bridge" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">Bridge</a>
            <a href="/ai" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">AI Guard</a>
            <a href="/network" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">Network</a>
            <a href="/server" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">Server</a>
            <a href="/support" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">Support</a>
            <a href="http://localhost:3001" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">Social</a>
            <a href="http://localhost:3002" className="hidden sm:inline text-xs text-white/50 hover:text-[#CC0000]">Chat</a>
            <span className="hidden sm:block text-white/40 font-mono text-xs">{addr.slice(0, 14)}…</span>
            <button onClick={lock} className="bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg text-xs hover:border-[#CC0000]">
              Lock
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-5xl mx-auto p-5 space-y-5">
        {/* AI trust score */}
        {trust && (
          <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-black ${
                trust.trust_score > 80 ? 'bg-green-900/60 text-green-300'
                  : trust.trust_score > 60 ? 'bg-[#1d1d1d] text-white'
                  : trust.trust_score > 40 ? 'bg-yellow-900/50 text-yellow-300'
                  : 'bg-red-900/60 text-red-300'}`}>
                {trust.trust_score}
              </div>
              <div>
                <p className="text-xs font-bold">AI trust score · {trust.grade}</p>
                <p className="text-white/35 text-[11px]">
                  {trust.reports?.count ?? 0} community report(s) · scored 1-100 by DevilGuard AI
                </p>
              </div>
            </div>
            <a href="/support" className="text-[11px] bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">
              Report a wallet
            </a>
          </section>
        )}

        {/* Balance */}
        <section className="bg-gradient-to-br from-[#1a0000] to-[#111] border border-[#330000] rounded-3xl p-6">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <p className="text-white/40 text-xs uppercase tracking-widest">Available balance</p>
              <div className="flex items-center gap-3 mt-1">
                <img src="/devilcoin_logo.png" alt="DVC" className="w-9 h-9 rounded-full object-cover" />
                <p className="text-4xl font-black">{dvc(balance)} <span className="text-[#CC0000] text-xl">DVC</span></p>
              </div>
              <p className="text-white/40 text-xs mt-2">
                Staked: <span className="text-white/70">{dvc(staked)} DVC</span> · Nonce: {info?.nonce ?? 0} · Txs: {info?.tx_count ?? 0}
              </p>
            </div>
            <button onClick={faucet} disabled={!!busy}
              className="bg-[#CC0000] hover:bg-[#990000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50">
              Testnet faucet (100 DVC)
            </button>
          </div>
          <div className="mt-4 flex items-center gap-2 bg-black/30 border border-[#330000] rounded-xl px-3 py-2">
            <code className="text-[11px] font-mono text-white/60 break-all flex-1">{addr}</code>
            <button onClick={() => { navigator.clipboard.writeText(addr); setToast('Address copied'); }}
              className="text-[#CC0000] text-xs font-bold">Copy</button>
          </div>
        </section>

        {(toast || error) && (
          <div className={`rounded-xl px-4 py-3 text-sm ${error ? 'bg-red-950/60 border border-red-800 text-red-300' : 'bg-green-950/50 border border-green-800 text-green-300'}`}>
            {error || toast}
            {!error && lastTx && (
              <a href={`${SCAN}/tx/${lastTx}`} target="_blank" rel="noreferrer" className="block mt-1 underline text-xs">
                View transaction in DevilScan →
              </a>
            )}
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-2 flex-wrap">
          {([['wallet', 'Overview'], ['send', 'Send DVC'], ['validator', 'Validator'], ['activity', 'Activity']] as [Tab, string][]).map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)}
              className={`px-4 py-2 rounded-xl text-sm font-bold ${tab === id ? 'bg-[#CC0000]' : 'bg-[#151515] border border-[#2a0000] text-white/60 hover:text-white'}`}>
              {label}
            </button>
          ))}
        </div>

        {tab === 'wallet' && (
          <section className="grid sm:grid-cols-2 gap-4">
            <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <h3 className="font-bold text-sm mb-3">Wallet profile</h3>
              <p className="text-white/40 text-xs">Identity</p>
              <p className="font-mono text-[11px] break-all text-white/70 mb-3">{addr}</p>
              <p className="text-white/40 text-xs">Public key</p>
              <p className="font-mono text-[11px] break-all text-white/70 mb-3">{pub}</p>
              <button onClick={() => setShowSeed(!showSeed)} className="text-[#CC0000] text-xs font-bold">
                {showSeed ? 'Hide recovery seed' : 'Show recovery seed'}
              </button>
              {showSeed && (
                <code className="block mt-2 break-all bg-[#0a0a0a] border border-[#330000] rounded-lg p-3 text-[11px] text-green-400 font-mono">
                  {seed}
                </code>
              )}

              <div className="mt-4 pt-4 border-t border-[#2a0000]">
                <p className="text-white/40 text-xs mb-2">Change wallet password</p>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    className="flex-1 bg-[#1d1d1d] border border-[#330000] rounded-lg px-3 py-2 text-xs focus:border-[#CC0000] focus:outline-none"
                  />
                  <button
                    onClick={async () => {
                      if (!seed) return;
                      if (newPassword.length < 6) { setError('New password must be at least 6 characters'); return; }
                      try {
                        const blob = await encryptSeed(seed, newPassword);
                        localStorage.setItem(VAULT_KEY, blob);
                        setVault(blob);
                        setNewPassword('');
                        setError('');
                        setToast('Wallet password changed');
                      } catch (e: any) {
                        setError(e.message);
                      }
                    }}
                    disabled={!newPassword}
                    className="bg-[#1d1d1d] border border-[#330000] px-3 rounded-lg text-xs font-bold hover:border-[#CC0000] disabled:opacity-40"
                  >
                    Update
                  </button>
                </div>
                <p className="text-white/25 text-[11px] mt-2">
                  Re-encrypts the seed on this device. Your address, key and funds do not change.
                </p>
              </div>
            </div>
            <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <h3 className="font-bold text-sm mb-3">Network</h3>
              <dl className="text-xs space-y-2 text-white/60">
                <div className="flex justify-between"><dt>REST API</dt><dd className="font-mono">{API}</dd></div>
                <div className="flex justify-between"><dt>Decimals</dt><dd>{DECIMALS.toLocaleString()}</dd></div>
                <div className="flex justify-between"><dt>Min gas</dt><dd>{dvc(MIN_GAS_FEE)} DVC</dd></div>
                <div className="flex justify-between"><dt>Min stake</dt><dd>{dvc(MIN_STAKE)} DVC</dd></div>
              </dl>
              <p className="text-white/25 text-[11px] mt-4">
                Every transfer is signed locally with Ed25519 over the transaction hash. The node
                verifies the signature and address before accepting it.
              </p>
            </div>
          </section>
        )}

        {tab === 'send' && (
          <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 max-w-xl">
            <h3 className="font-bold text-sm mb-4">Send DVC</h3>
            <label className="text-white/40 text-xs">Recipient address</label>
            <input value={to} onChange={(e) => setTo(e.target.value.trim())} placeholder="db1x…"
              className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-4 py-3 text-sm font-mono mt-1 mb-3 focus:border-[#CC0000] focus:outline-none" />
            <label className="text-white/40 text-xs">Amount (DVC)</label>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal"
              className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-4 py-3 text-sm mt-1 mb-3 focus:border-[#CC0000] focus:outline-none" />
            <p className="text-white/30 text-[11px] mb-4">
              Network fee: max(0.30% of amount, {dvc(MIN_GAS_FEE)} DVC) · nonce {info?.nonce ?? 0}
            </p>
            <button onClick={send} disabled={!!busy}
              className="w-full bg-[#CC0000] hover:bg-[#990000] rounded-xl py-3 font-bold text-sm disabled:opacity-50">
              {busy || 'Sign & send'}
            </button>
            <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-white/40">
              <button onClick={() => setTo('db1xmining_pool_devilchain_000000000')} className="underline">use mining pool</button>
              <button onClick={() => setTo('db1xdev_nexuzy_lab_david0154_00000000')} className="underline">use dev wallet</button>
            </div>
          </section>
        )}

        {tab === 'validator' && (
          <section className="grid md:grid-cols-2 gap-4">
            <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <h3 className="font-bold text-sm mb-4">Stake / Unstake</h3>
              <label className="text-white/40 text-xs">Amount (DVC)</label>
              <input value={stakeAmount} onChange={(e) => setStakeAmount(e.target.value)} inputMode="decimal"
                className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-4 py-3 text-sm mt-1 mb-3 focus:border-[#CC0000] focus:outline-none" />
              <div className="flex gap-2">
                <button onClick={stake} disabled={!!busy}
                  className="flex-1 bg-[#CC0000] hover:bg-[#990000] rounded-xl py-3 font-bold text-sm disabled:opacity-50">
                  Stake
                </button>
                <button onClick={unstake} disabled={!!busy}
                  className="flex-1 bg-[#1d1d1d] border border-[#330000] rounded-xl py-3 font-bold text-sm hover:border-[#CC0000] disabled:opacity-50">
                  Unstake
                </button>
              </div>
              <p className="text-white/30 text-[11px] mt-3">Minimum stake {dvc(MIN_STAKE)} DVC. Staked funds are locked until you unstake.</p>
            </div>

            <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <h3 className="font-bold text-sm mb-3">Validator login</h3>
              <p className="text-white/40 text-xs mb-3">
                Signs <code className="text-green-400">login:{'{'}address{'}'}:{'{'}timestamp{'}'}</code> and verifies it on the node.
              </p>
              <button onClick={validatorLogin} disabled={!!busy}
                className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl py-3 font-bold text-sm hover:border-[#CC0000] disabled:opacity-50">
                {busy || 'Verify wallet & validator status'}
              </button>
              {validator && (
                <div className="mt-4 text-xs space-y-2 text-white/60">
                  <div className="flex justify-between"><span>Authenticated</span><span className="text-green-400">yes</span></div>
                  <div className="flex justify-between"><span>Is validator</span><span className={validator.is_validator ? 'text-green-400' : 'text-yellow-400'}>{String(validator.is_validator)}</span></div>
                  <div className="flex justify-between"><span>Stake</span><span>{dvc(validator.stake)} DVC</span></div>
                  <div className="flex justify-between"><span>Reputation</span><span>{validator.reputation}</span></div>
                  <div className="flex justify-between"><span>Blocks produced</span><span>{validator.blocks_produced}</span></div>
                </div>
              )}
            </div>
          </section>
        )}

        {tab === 'activity' && (
          <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
            <h3 className="font-bold text-sm mb-4">Recent transactions</h3>
            {!info?.transactions?.length ? (
              <p className="text-white/30 text-sm">No transactions yet. Use the faucet to fund this wallet.</p>
            ) : (
              <div className="space-y-2">
                {info.transactions.slice(0, 15).map((tx: any) => {
                  const outgoing = tx.from === addr;
                  return (
                    <div key={tx.tx_hash} className="flex items-center justify-between gap-3 bg-[#0f0f0f] border border-[#220000] rounded-xl px-4 py-3">
                      <div className="min-w-0">
                        <p className={`text-xs font-bold ${outgoing ? 'text-red-400' : 'text-green-400'}`}>
                          {outgoing ? '↑ Sent' : '↓ Received'} {dvc(tx.amount)} DVC
                        </p>
                        <p className="text-white/30 font-mono text-[11px] truncate">{outgoing ? tx.to : tx.from}</p>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <p className="text-white/30 text-[11px]">{new Date(tx.timestamp * 1000).toLocaleString()}</p>
                        <p className="text-white/20 font-mono text-[10px]">{tx.tx_hash.slice(0, 12)}…</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <p className="text-white/20 text-[11px] text-center pb-6">
          DevilWallet · keys stay in your browser ·<br />
          Powered by <b className="text-white/40">Devil One Pvt Ltd</b> · Built by{' '}
          <a className="underline" href="https://nexuzy.in" target="_blank" rel="noreferrer">Nexuzy Lab</a>
          {' '}· <a className="underline" href="/network">Networks</a> ·{' '}
          <a className="underline" href="/server">Server &amp; ports</a> ·{' '}
          <a className="underline" href="/support">Support</a><br />
          <a className="underline" href="http://localhost:3000">DevilScan</a> ·
          {' '}<a className="underline" href="http://localhost:3001">DevilSocial</a> ·
          {' '}<a className="underline" href="http://localhost:3002">DevilChat</a>
        </p>
      </div>
    </main>
  );
}
