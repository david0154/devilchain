'use client';

import { useCallback, useEffect, useState } from 'react';
import { BRIDGE, svcGet, svcPost } from '../../lib/services';

type Chain = { id: string; symbol: string; fee: number };

export default function BridgePage() {
  const [chains, setChains] = useState<Record<string, Chain>>({});
  const [fromChain, setFromChain] = useState('devilchain');
  const [toChain, setToChain] = useState('bsc');
  const [fromAddr, setFromAddr] = useState('');
  const [toAddr, setToAddr] = useState('');
  const [amount, setAmount] = useState('10');
  const [quote, setQuote] = useState<any>(null);
  const [order, setOrder] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [online, setOnline] = useState<boolean | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const h = await svcGet<any>(BRIDGE, '/health');
        setOnline(h?.status === 'ok');
        const c = await svcGet<any>(BRIDGE, '/chains');
        setChains(c?.chains ?? {});
      } catch {
        setOnline(false);
      }
    })();
    const addr = localStorage.getItem('devilwallet_addr') || '';
    if (addr) setFromAddr(addr);
  }, []);

  const loadHistory = useCallback(async () => {
    if (!fromAddr) return;
    try {
      const h = await svcGet<any>(BRIDGE, `/bridge/history/${encodeURIComponent(fromAddr)}`);
      setHistory(h?.bridges ?? []);
    } catch { /* bridge offline */ }
  }, [fromAddr]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const getQuote = async () => {
    setErr(''); setMsg(''); setBusy('quote');
    try {
      const q = await svcGet<any>(
        BRIDGE, `/quote?from_chain=${fromChain}&to_chain=${toChain}&amount=${Number(amount) || 0}`,
      );
      setQuote(q);
    } catch (e: any) {
      setQuote(null);
      setErr(`Quote failed: ${e.message}`);
    } finally { setBusy(''); }
  };

  const initiate = async () => {
    setErr(''); setMsg(''); setBusy('initiate');
    try {
      const r = await svcPost<any>(BRIDGE, '/bridge/initiate', {
        from_chain: fromChain, to_chain: toChain,
        from_addr: fromAddr.trim(), to_addr: toAddr.trim(),
        amount: Number(amount) || 0,
        token: chains[fromChain]?.symbol ?? 'DVC',
      });
      setOrder(r);
      setMsg(`Bridge order ${r.bridge_id} created — status ${r.status}`);
      await loadHistory();
    } catch (e: any) {
      setErr(`Bridge failed: ${e.message}`);
    } finally { setBusy(''); }
  };

  const confirmLock = async () => {
    if (!order) return;
    setErr(''); setMsg(''); setBusy('lock');
    try {
      const r = await svcPost<any>(BRIDGE, '/bridge/lock', {
        chain: fromChain, address: fromAddr.trim(),
        amount: Number(amount) || 0, tx_hash: `dvl_${Date.now().toString(16)}`,
      });
      setOrder({ ...order, ...r });
      setMsg(`Lock confirmed — ${r.net_amount} ${chains[fromChain]?.symbol ?? 'DVC'} minted on ${r.to_chain} (mint tx ${r.mint_tx})`);
      await loadHistory();
    } catch (e: any) {
      setErr(`Lock failed: ${e.message}`);
    } finally { setBusy(''); }
  };

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white px-4 py-8">
      <div className="max-w-3xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000]">DevilBridge</h1>
              <p className="text-white/30 text-xs">Move DVC to Ethereum, BSC, Polygon or Solana</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a href="/" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Wallet</a>
            <a href="/ai" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">AI Guard</a>
          </div>
        </header>

        <p className={`text-xs ${online === null ? 'text-white/30' : online ? 'text-green-400' : 'text-red-400'}`}>
          {online === null ? 'Checking bridge relayer…'
            : online ? `Bridge relayer online at ${BRIDGE}`
            : `Bridge relayer unreachable at ${BRIDGE} — start it with docker compose up -d devilbridge`}
        </p>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">New transfer</h2>
          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <label className="space-y-1">
              <span className="text-white/40 text-xs">From chain</span>
              <select value={fromChain} onChange={(e) => setFromChain(e.target.value)}
                className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2">
                {Object.keys(chains).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-white/40 text-xs">To chain</span>
              <select value={toChain} onChange={(e) => setToChain(e.target.value)}
                className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2">
                {Object.keys(chains).map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <input value={fromAddr} onChange={(e) => setFromAddr(e.target.value.trim())}
              placeholder="Your wallet address (db1x… or 0x…)"
              className="sm:col-span-2 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 font-mono text-xs" />
            <input value={toAddr} onChange={(e) => setToAddr(e.target.value.trim())}
              placeholder="Destination address on the target chain"
              className="sm:col-span-2 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 font-mono text-xs" />
            <input value={amount} onChange={(e) => setAmount(e.target.value)}
              placeholder="Amount"
              className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2" />
            <button onClick={getQuote} disabled={busy === 'quote'}
              className="bg-[#1d1d1d] border border-[#330000] px-4 py-2 rounded-xl font-bold hover:border-[#CC0000] disabled:opacity-40">
              {busy === 'quote' ? 'Quoting…' : 'Get quote'}
            </button>
          </div>

          {quote && (
            <div className="bg-[#1d1d1d] border border-[#330000] rounded-xl p-3 text-xs space-y-1">
              <p>You send: <b>{quote.amount} {chains[quote.from_chain]?.symbol}</b> from {quote.from_chain}</p>
              <p>Bridge fee: {quote.bridge_fee} ({quote.fee_percent})</p>
              <p className="text-green-400">They receive: {quote.net_amount} {chains[quote.to_chain]?.symbol} on {quote.to_chain}</p>
            </div>
          )}

          <button onClick={initiate}
            disabled={!fromAddr || !toAddr || !(Number(amount) > 0) || busy === 'initiate'}
            className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            {busy === 'initiate' ? 'Creating order…' : 'Start bridge'}
          </button>

          {order && (
            <div className="bg-[#0f1a0f] border border-green-900 rounded-xl p-3 text-xs space-y-1">
              <p className="font-bold text-green-300">Bridge {order.bridge_id}</p>
              <p>status: {order.status}</p>
              {order.lock_address && <p className="break-all">lock address: {order.lock_address}</p>}
              {order.mint_tx && <p className="break-all">mint tx: {order.mint_tx}</p>}
              {order.status === 'pending_lock' && (
                <button onClick={confirmLock} disabled={busy === 'lock'}
                  className="mt-2 bg-[#1d1d1d] border border-green-900 px-3 py-1.5 rounded-lg font-bold disabled:opacity-40">
                  {busy === 'lock' ? 'Confirming…' : 'Confirm lock + mint'}
                </button>
              )}
            </div>
          )}

          {msg && <p className="text-green-400 text-xs">✓ {msg}</p>}
          {err && <p className="text-red-400 text-xs">{err}</p>}
        </section>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-sm">Your bridge history</h2>
            <button onClick={loadHistory} className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Refresh</button>
          </div>
          {history.length === 0 ? (
            <p className="text-white/25 text-xs mt-3">No bridge transfers for this address yet.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {history.map((b) => (
                <div key={b.bridge_id} className="bg-[#1d1d1d] border border-[#2a0000] rounded-xl px-3 py-2 text-xs flex justify-between gap-3">
                  <div>
                    <p className="font-mono">{b.bridge_id}</p>
                    <p className="text-white/30">{b.from_chain} → {b.to_chain} · {b.amount} {b.token}</p>
                  </div>
                  <span className={b.status === 'minted' ? 'text-green-400 self-center' : 'text-yellow-400 self-center'}>{b.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
