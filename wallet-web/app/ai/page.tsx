'use client';

import { useEffect, useState } from 'react';
import { AI, svcGet, svcPost } from '../../lib/services';

export default function AiGuardPage() {
  const [online, setOnline] = useState<boolean | null>(null);

  const [address, setAddress] = useState('');
  const [addrResult, setAddrResult] = useState<any>(null);

  const [tx, setTx] = useState({ from_addr: '', to_addr: '', amount: '100', gas_fee: '0.01' });
  const [txResult, setTxResult] = useState<any>(null);

  const [text, setText] = useState('');
  const [textResult, setTextResult] = useState<any>(null);

  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    svcGet<any>(AI, '/health')
      .then((h) => setOnline(h?.status === 'ok'))
      .catch(() => setOnline(false));
  }, []);

  const run = async (kind: string, fn: () => Promise<void>) => {
    setBusy(kind); setErr('');
    try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white px-4 py-8">
      <div className="max-w-3xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000]">DevilGuard AI</h1>
              <p className="text-white/30 text-xs">Risk scoring for addresses, transactions and content</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a href="/" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Wallet</a>
            <a href="/bridge" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Bridge</a>
          </div>
        </header>

        <p className={`text-xs ${online === null ? 'text-white/30' : online ? 'text-green-400' : 'text-red-400'}`}>
          {online === null ? 'Checking AI engine…'
            : online ? `AI engine online at ${AI}`
            : `AI engine unreachable at ${AI} — start it with docker compose up -d devilguard-ai`}
        </p>
        {err && <p className="text-red-400 text-xs">{err}</p>}

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">Scan an address</h2>
          <div className="flex gap-2">
            <input value={address} onChange={(e) => setAddress(e.target.value.trim())}
              placeholder="db1x… address"
              className="flex-1 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-xs font-mono" />
            <button
              onClick={() => run('addr', async () => setAddrResult(await svcPost(AI, '/scan/address', { address })))}
              disabled={!address || busy === 'addr'}
              className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
              {busy === 'addr' ? 'Scanning…' : 'Scan'}
            </button>
          </div>
          {addrResult && (
            <div className="bg-[#1d1d1d] border border-[#330000] rounded-xl p-3 text-xs space-y-1">
              <p className={addrResult.safe ? 'text-green-400' : 'text-red-400'}>
                {addrResult.safe ? 'No spam signals — looks safe' : 'Flagged by the AI guard'}
              </p>
              <p>spam: {String(addrResult.is_spam)} · blacklisted: {String(addrResult.blacklisted)}</p>
            </div>
          )}
        </section>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">Score a transaction</h2>
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <input value={tx.from_addr} onChange={(e) => setTx({ ...tx, from_addr: e.target.value.trim() })}
              placeholder="From address" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 font-mono" />
            <input value={tx.to_addr} onChange={(e) => setTx({ ...tx, to_addr: e.target.value.trim() })}
              placeholder="To address" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 font-mono" />
            <input value={tx.amount} onChange={(e) => setTx({ ...tx, amount: e.target.value })}
              placeholder="Amount (DVC)" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2" />
            <input value={tx.gas_fee} onChange={(e) => setTx({ ...tx, gas_fee: e.target.value })}
              placeholder="Gas fee (DVC)" className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2" />
          </div>
          <button
            onClick={() => run('tx', async () => setTxResult(await svcPost(AI, '/scan/tx', {
              from_addr: tx.from_addr, to_addr: tx.to_addr,
              amount: Number(tx.amount) || 0, gas_fee: Number(tx.gas_fee) || 0,
            })))}
            disabled={!tx.from_addr || !tx.to_addr || busy === 'tx'}
            className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            {busy === 'tx' ? 'Scoring…' : 'Score transaction'}
          </button>
          {txResult && (
            <pre className="bg-black/40 rounded-lg p-3 text-[11px] overflow-x-auto text-white/70">
              {JSON.stringify(txResult, null, 2)}
            </pre>
          )}
        </section>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">Moderate content (social / chat)</h2>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3}
            placeholder="Paste a post or message…"
            className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-xs" />
          <button
            onClick={() => run('text', async () => setTextResult(await svcPost(AI, '/moderate', { text })))}
            disabled={!text || busy === 'text'}
            className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            {busy === 'text' ? 'Checking…' : 'Check content'}
          </button>
          {textResult && (
            <div className="bg-[#1d1d1d] border border-[#330000] rounded-xl p-3 text-xs space-y-1">
              <p className={textResult.safe ? 'text-green-400' : 'text-red-400'}>
                {textResult.action} · risk {textResult.risk_score}
              </p>
              {textResult.flagged_patterns?.length > 0 && (
                <p className="text-white/40">flagged: {textResult.flagged_patterns.join(', ')}</p>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
