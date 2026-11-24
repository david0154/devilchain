'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { apiGet, dvc } from '../../../lib/api';

const AI = process.env.NEXT_PUBLIC_AI_URL || 'http://localhost:8547';

export default function WalletPage() {
  const { address } = useParams();
  const [wallet, setWallet] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [trust, setTrust] = useState<any>(null);
  const [reportMsg, setReportMsg] = useState('');

  useEffect(() => {
    if (!address) return;
    apiGet(`/api/wallet/${address}`)
      .then(d => setWallet(d))
      .catch(() => setWallet(null))
      .finally(() => setLoading(false));
    fetch(`${AI}/trust/${address}`)
      .then((r) => r.json())
      .then(setTrust)
      .catch(() => setTrust(null));
  }, [address]);

  const txs = wallet?.transactions ?? [];

  const report = async () => {
    const reason = window.prompt('What is wrong with this wallet? (never include seed phrases)');
    if (!reason || reason.trim().length < 4) return;
    try {
      const res = await fetch(`${AI}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, reason: reason.trim(), reporter: 'explorer' }),
      });
      if (!res.ok) throw new Error('report failed');
      setReportMsg('Report recorded — the trust score will drop.');
      fetch(`${AI}/trust/${address}`).then((r) => r.json()).then(setTrust).catch(() => {});
    } catch {
      setReportMsg('Could not record the report.');
    }
  };

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white">
      <header className="bg-[#1A1A1A] border-b border-[#CC0000] px-6 py-4 flex items-center gap-4">
        <Link href="/" className="text-[#CC0000] font-bold text-xl">DevilScan</Link>
        <span className="text-white/40">/</span>
        <span className="text-white/70">Wallet</span>
      </header>
      <div className="max-w-4xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-bold text-[#CC0000] mb-2">Wallet Details</h1>
        <p className="text-white/40 font-mono text-sm mb-6 break-all">{address}</p>
        {loading && <p className="text-white/40">Loading...</p>}
        {!loading && !wallet && (
          <div className="bg-[#1A1A1A] border border-[#330000] rounded-xl p-6 text-center">
            <p className="text-red-400">Wallet not found (no balance or transactions yet).</p>
          </div>
        )}
        {wallet && (
          <>
            {trust && (
              <div className={`rounded-xl border p-4 mb-6 ${trust.trust_score > 80 ? 'border-green-900 bg-[#0f1a0f]'
                : trust.trust_score > 60 ? 'border-[#2a0000] bg-[#151515]'
                : trust.trust_score > 40 ? 'border-yellow-900 bg-[#1a1200]'
                : 'border-red-900 bg-[#1a0808]'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-white/40 text-xs uppercase tracking-widest">AI trust score</p>
                    <p className="text-3xl font-black mt-1">
                      {trust.trust_score}<span className="text-sm text-white/30">/100</span>
                      <span className="ml-3 text-xs px-2 py-0.5 rounded-full bg-black/40">{trust.grade}</span>
                    </p>
                  </div>
                  <button onClick={report} className="text-[11px] bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">
                    Report wallet
                  </button>
                </div>
                {trust.reports?.count > 0 && (
                  <p className="text-red-400 text-xs mt-2">{trust.reports.count} community report(s) on file</p>
                )}
                <ul className="mt-3 space-y-1 text-[11px] text-white/45">
                  {(trust.factors ?? []).map((f: any, i: number) => (
                    <li key={i}><span className={f.delta >= 0 ? 'text-green-400' : 'text-red-400'}>{f.delta >= 0 ? '+' : ''}{f.delta}</span> {f.reason}</li>
                  ))}
                </ul>
                {reportMsg && <p className="text-green-400 text-[11px] mt-2">{reportMsg}</p>}
                <p className="text-white/20 text-[10px] mt-2">
                  Scored by DevilGuard AI from on-chain activity and reports — not financial advice.
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
              {[
                { label: 'Balance', value: `${dvc(wallet.balance)} DVC` },
                { label: 'Staked', value: `${dvc(wallet.staked)} DVC` },
                { label: 'Transactions', value: wallet.tx_count ?? 0 },
                { label: 'Nonce', value: wallet.nonce ?? 0 },
              ].map(s => (
                <div key={s.label} className="bg-[#1A1A1A] border border-[#330000] rounded-xl p-4">
                  <p className="text-white/40 text-xs mb-1">{s.label}</p>
                  <p className="text-[#CC0000] font-bold text-lg">{String(s.value)}</p>
                </div>
              ))}
            </div>
            {txs.length > 0 && (
              <div className="bg-[#1A1A1A] border border-[#330000] rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#330000]">
                  <h2 className="font-bold text-white/70">Recent Transactions</h2>
                </div>
                {txs.map((tx: any) => (
                  <div key={tx.tx_hash} className="px-6 py-3 border-b border-[#1A0000] flex justify-between items-center hover:bg-[#220000]">
                    <div>
                      <Link href={`/tx/${tx.tx_hash}`} className="text-[#CC0000] font-mono text-xs hover:underline">
                        {tx.tx_hash?.slice(0, 20)}...
                      </Link>
                      <p className="text-white/40 text-xs">{tx.from === address ? '→ Sent' : '← Received'}</p>
                    </div>
                    <span className="text-white/80 text-sm font-bold">{dvc(tx.amount)} DVC</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
