'use client';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { apiGet, dvc } from '../lib/api';

function StatCard({ label, value, sub, color = '#CC0000' }: any) {
  return (
    <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 flex flex-col gap-1 hover:border-[#CC0000] transition-all">
      <span className="text-white/40 text-xs uppercase tracking-widest">{label}</span>
      <span className="text-2xl font-bold" style={{ color }}>{value ?? '—'}</span>
      {sub && <span className="text-white/30 text-xs">{sub}</span>}
    </div>
  );
}

function TxRow({ tx }: any) {
  return (
    <tr className="border-b border-[#1a0000] hover:bg-[#1e0000] transition-colors">
      <td className="px-4 py-3">
        <Link href={`/tx/${tx.tx_hash}`} className="text-[#CC0000] font-mono text-xs hover:underline">
          {tx.tx_hash?.slice(0, 18)}...
        </Link>
      </td>
      <td className="px-4 py-3 font-mono text-xs text-white/50">{tx.from?.slice(0, 14)}...</td>
      <td className="px-4 py-3 font-mono text-xs text-white/50">{tx.to?.slice(0, 14)}...</td>
      <td className="px-4 py-3 text-sm font-bold text-green-400">{dvc(tx.amount)} DVC</td>
      <td className="px-4 py-3 text-xs text-white/40">{dvc(tx.gas_fee)} DVC</td>
      <td className="px-4 py-3">
        <span className="bg-green-900/50 text-green-400 px-2 py-0.5 rounded-full text-xs">Confirmed</span>
        {tx.tx_type === 'treasury' && (
          <span className="ml-2 bg-[#330000] text-[#ff8080] px-2 py-0.5 rounded-full text-[10px] uppercase tracking-wide">Treasury</span>
        )}
      </td>
    </tr>
  );
}

function BlockRow({ block }: any) {
  return (
    <tr className="border-b border-[#1a0000] hover:bg-[#1e0000] transition-colors">
      <td className="px-4 py-3">
        <Link href={`/block/${block.height}`} className="text-[#CC0000] font-mono text-sm font-bold hover:underline">
          #{block.height}
        </Link>
      </td>
      <td className="px-4 py-3 font-mono text-xs text-white/50">{block.block_hash?.slice(0, 18) ?? '—'}...</td>
      <td className="px-4 py-3 text-xs text-white/50">{block.validator?.slice(0, 14) ?? 'genesis'}...</td>
      <td className="px-4 py-3 text-sm text-white/70">{block.tx_count ?? 0} txs</td>
      <td className="px-4 py-3 text-xs text-white/40">
        {block.timestamp ? new Date(block.timestamp * 1000).toLocaleTimeString() : 'just now'}
      </td>
      <td className="px-4 py-3">
        <span className="text-yellow-400 text-xs">{block.ai_score ?? '—'}/100</span>
      </td>
    </tr>
  );
}

export default function HomePage() {
  const [status, setStatus]     = useState<any>(null);
  const [blocks, setBlocks]     = useState<any[]>([]);
  const [txs, setTxs]           = useState<any[]>([]);
  const [validators, setVals]   = useState<any[]>([]);
  const [coin, setCoin]         = useState<any>(null);
  const [holders, setHolders]   = useState<any[]>([]);
  const [totalStaked, setTotalStaked] = useState(0);
  const [safety, setSafety] = useState<any>(null);
  const [search, setSearch]     = useState('');
  const [loading, setLoading]   = useState(true);

  const fetchAll = useCallback(async () => {
    const [s, b, t, v, c, h] = await Promise.allSettled([
      apiGet('/api/status'),
      apiGet('/api/blocks?limit=10'),
      apiGet('/api/transactions?limit=10'),
      apiGet('/api/validators'),
      apiGet('/api/coin'),
      apiGet('/api/holders?limit=15'),
    ]);
    if (s.status === 'fulfilled') setStatus(s.value);
    if (b.status === 'fulfilled') setBlocks(b.value?.blocks ?? []);
    if (t.status === 'fulfilled') setTxs(t.value?.transactions ?? []);
    if (v.status === 'fulfilled') setVals(v.value?.validators ?? []);
    if (c.status === 'fulfilled') setCoin(c.value);
    if (h.status === 'fulfilled') {
      setHolders(h.value?.holders ?? []);
      setTotalStaked(Number(h.value?.total_staked ?? 0));
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);
  useEffect(() => {
    const AI = process.env.NEXT_PUBLIC_AI_URL || 'http://localhost:8547';
    const load = () => fetch(`${AI}/summary`).then((r) => r.json()).then(setSafety).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const t = setInterval(fetchAll, 5000);
    return () => clearInterval(t);
  }, [fetchAll]);

  const feesInBlocks = blocks.reduce((sum, b) => sum + Number(b.total_fees ?? 0), 0);
  const avgFee = txs.length
    ? txs.reduce((sum, t) => sum + Number(t.gas_fee ?? 0), 0) / txs.length
    : 0;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = search.trim();
    if (!q) return;
    if (q.startsWith('db1x')) window.location.href = `/wallet/${q}`;
    else if (q.length === 64) window.location.href = `/tx/${q}`;
    else if (!isNaN(Number(q))) window.location.href = `/block/${q}`;
    else window.location.href = `/tx/${q}`;
  };

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white font-sans">
      {/* HEADER */}
      <header className="bg-[#111] border-b border-[#CC0000]/40 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/devilscan_logo.png" alt="DevilScan" className="w-9 h-9 rounded-full object-cover" />
            <span className="text-[#CC0000] font-black text-xl tracking-tight">DevilScan</span>
            <span className="text-white/20 text-xs">Explorer</span>
          </div>
          <nav className="hidden md:flex items-center gap-6 text-sm">
            {[['/', 'Home'], ['/validators', 'Validators'], ['/coin', 'Coin'], ['/docs', 'Docs']].map(([href, label]) => (
              <Link key={href} href={href} className="text-white/50 hover:text-[#CC0000] transition-colors">{label}</Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${status ? 'bg-green-400 animate-pulse' : 'bg-red-500'}`} />
            <span className={`${status ? 'text-green-400' : 'text-red-400'} text-xs`}>
              {status ? 'Testnet Live' : 'Node unreachable'}
            </span>
          </div>
        </div>
      </header>

      {/* HERO SEARCH */}
      <section className="bg-gradient-to-b from-[#1a0000] to-[#0D0D0D] py-12 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <img src="/devilchain_logo.png" alt="DevilChain" className="w-20 h-20 mx-auto rounded-2xl object-cover mb-4" />
          <h1 className="text-4xl font-black text-white mb-2">
            Devil<span className="text-[#CC0000]">Chain</span> Explorer
          </h1>
          <p className="text-white/40 mb-8">Search blocks, transactions, wallets on DevilChain testnet</p>
          <form onSubmit={handleSearch} className="flex gap-2">
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by TX hash / wallet address (db1x...) / block height"
              className="flex-1 bg-[#1a1a1a] border border-[#330000] rounded-xl px-4 py-3 text-white placeholder-white/20 focus:border-[#CC0000] focus:outline-none text-sm"
            />
            <button type="submit"
              className="bg-[#CC0000] hover:bg-[#990000] text-white px-6 py-3 rounded-xl font-bold text-sm transition-colors">
              Search
            </button>
          </form>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-6 py-8 space-y-10">
        {/* COIN STATS */}
        <section>
          <h2 className="text-white/40 text-xs uppercase tracking-widest mb-4">DevilCoin (DVC/DVL)</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard label="Total Supply" value="1B DVC" sub="Fixed" />
            <StatCard label="Symbol"       value="DVC/DVL" sub="Native coin" color="#f59e0b" />
            <StatCard label="Decimals"     value={coin?.decimals ?? 6} sub="µDVC units" color="#60a5fa" />
            <StatCard label="Block Reward" value={coin ? `${dvc(coin.block_reward)} DVC` : '50 DVC'} sub="Per block" color="#34d399" />
            <StatCard label="Min Gas Fee"  value={coin ? `${dvc(coin.min_gas_fee)} DVC` : '0.01 DVC'} sub="Per TX" color="#a78bfa" />
            <StatCard label="Min Stake"    value={coin ? `${dvc(coin.min_stake)} DVC` : '100 DVC'} sub="Validator" color="#fb923c" />
            <StatCard label="Consensus"    value="DHP" sub="PoS+µPoW+AI" color="#f472b6" />
            <StatCard label="Contract"     value="Native" sub="No token contract" color="#f87171" />
          </div>
          <p className="text-white/25 text-[11px] mt-3">
            DVC is the chain&apos;s native coin — balances, staking and NFTs are protocol state, so there is
            no token contract address. The ERC-20 in <code className="text-white/50">contracts/DevilCoin.sol</code>{' '}
            is only the bridge representation used on EVM chains.{' '}
            <Link href="/docs#coin" className="underline text-[#CC0000]">Details</Link>
          </p>
        </section>

        {/* AI SAFETY STRIP */}
        {safety && (
          <section className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            safety.overall_safety_score >= 70 ? 'border-green-900 bg-[#0f1a0f]'
              : safety.overall_safety_score >= 45 ? 'border-yellow-900 bg-[#1a1200]'
              : 'border-red-900 bg-[#1a0808]'}`}>
            <div className="flex items-center gap-3">
              <span className="text-2xl font-black">{safety.overall_safety_score}</span>
              <div>
                <p className="text-xs font-bold">AI chain safety score</p>
                <p className="text-white/40 text-[11px]">
                  top-holder trust {safety.average_top_holder_trust}/100 · {safety.alerts} alerts ·
                  {' '}{safety.flagged_transactions} flagged tx
                </p>
                {safety.score_breakdown && (
                  <p className="text-white/25 text-[10px] mt-0.5">
                    base {safety.score_breakdown.base_trust}{' '}
                    {safety.score_breakdown.holder_bonus_over_base >= 0 ? '+' : '−'}{' '}
                    {Math.abs(safety.score_breakdown.holder_bonus_over_base)} holder bonus −{' '}
                    {safety.score_breakdown.alert_penalty} penalty ·{' '}
                    <Link href="/docs#safety" className="underline">how this is scored</Link>
                  </p>
                )}
              </div>
            </div>
            <div className="text-[11px] text-white/35 flex gap-3">
              <a className="underline" href={`${process.env.NEXT_PUBLIC_AI_URL || 'http://localhost:8547'}/trust`}>Trust API</a>
              <a className="underline" href="/docs">Docs</a>
              <a className="underline" href="http://localhost:3003/support">Report a wallet</a>
            </div>
          </section>
        )}

        {/* NETWORK STATS */}
        <section>
          <h2 className="text-white/40 text-xs uppercase tracking-widest mb-4">Network Status</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <StatCard label="Block Height"  value={status?.height ?? '—'} sub="Latest block" />
            <StatCard label="Network"       value={status?.network ?? 'unreachable'} sub={status?.chain_id ?? '—'} color="#60a5fa" />
            <StatCard label="Validators"    value={validators.length || status?.validator_count || 0} sub="Registered" color="#34d399" />
            <StatCard label="Total TXs"     value={status?.total_txs ?? 0} sub="All time" color="#f59e0b" />
            <StatCard label="Gas fee (min)" value={`${dvc(coin?.min_gas_fee ?? 10000)} DVC`} sub="Charged per TX" color="#a78bfa" />
            <StatCard label="Avg fee (latest)" value={`${dvc(Math.round(avgFee))} DVC`} sub="Last 10 TXs" color="#c084fc" />
            <StatCard label="Fees (last blocks)" value={`${dvc(feesInBlocks)} DVC`} sub="Distributed per split" color="#f472b6" />
            <StatCard label="Total staked" value={`${dvc(totalStaked)} DVC`} sub="Validators" color="#fb923c" />
          </div>
        </section>

        {/* BLOCKS + TXS */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* LATEST BLOCKS */}
          <section>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-white font-bold">Latest Blocks</h2>
              <span className="text-white/30 text-xs">auto-refresh 5s</span>
            </div>
            <div className="bg-[#151515] border border-[#2a0000] rounded-2xl overflow-hidden">
              {loading ? (
                <div className="p-8 text-center text-white/30">Loading blocks...</div>
              ) : blocks.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-white/30 mb-2">No blocks indexed yet</p>
                  <p className="text-white/20 text-xs">Mining in progress... blocks will appear here</p>
                </div>
              ) : (
                <table className="w-full">
                  <thead><tr className="border-b border-[#2a0000]">
                    {['Height','Hash','Validator','TXs','Time','AI'].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-white/30 text-xs">{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>{blocks.map((b: any) => <BlockRow key={b.height} block={b} />)}</tbody>
                </table>
              )}
            </div>
          </section>

          {/* LATEST TXS */}
          <section>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-white font-bold">Latest Transactions</h2>
              <span className="text-white/30 text-xs">with gas fees</span>
            </div>
            <div className="bg-[#151515] border border-[#2a0000] rounded-2xl overflow-hidden">
              {loading ? (
                <div className="p-8 text-center text-white/30">Loading transactions...</div>
              ) : txs.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-white/30 mb-2">No transactions yet</p>
                  <p className="text-white/20 text-xs">Send DVC to see transactions here</p>
                </div>
              ) : (
                <table className="w-full">
                  <thead><tr className="border-b border-[#2a0000]">
                    {['TX Hash','From','To','Amount','Fee','Status'].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-white/30 text-xs">{h}</th>
                    ))}
                  </tr></thead>
                  <tbody>{txs.map((tx: any) => <TxRow key={tx.tx_hash} tx={tx} />)}</tbody>
                </table>
              )}
            </div>
          </section>
        </div>

        {/* TOP HOLDERS */}
        <section>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-white font-bold">Top holders</h2>
            <span className="text-white/30 text-xs">richest on-chain balances</span>
          </div>
          <div className="bg-[#151515] border border-[#2a0000] rounded-2xl overflow-hidden">
            {holders.length === 0 ? (
              <div className="p-6 text-center text-white/30">No holders indexed yet</div>
            ) : (
              <table className="w-full">
                <thead><tr className="border-b border-[#2a0000]">
                  {['#', 'Address', 'Balance', 'Share'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-white/30 text-xs">{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {holders.map((h: any) => (
                    <tr key={h.address} className="border-b border-[#1a0000] hover:bg-[#1e0000]">
                      <td className="px-4 py-3 text-white/30 text-sm">{h.rank}</td>
                      <td className="px-4 py-3">
                        <Link href={`/wallet/${h.address}`} className="text-[#CC0000] font-mono text-xs hover:underline">
                          {h.address?.slice(0, 26)}{(h.address?.length ?? 0) > 26 ? '…' : ''}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-sm font-bold text-green-400">{dvc(h.balance)} DVC</td>
                      <td className="px-4 py-3 text-xs text-white/40">{Number(h.share_pct ?? 0).toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* VALIDATORS */}
        <section>
          <h2 className="text-white font-bold mb-4">Active Validators</h2>
          <div className="bg-[#151515] border border-[#2a0000] rounded-2xl overflow-hidden">
            {validators.length === 0 ? (
              <div className="p-6 text-center text-white/30">No validators yet — stake 100 DVC to register</div>
            ) : (
              <table className="w-full">
                <thead><tr className="border-b border-[#2a0000]">
                  {['#','Address','Staked','Reputation','Blocks','Status'].map(h => (
                    <th key={h} className="px-4 py-3 text-left text-white/30 text-xs">{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {validators.map((v: any, i: number) => (
                    <tr key={v.address} className="border-b border-[#1a0000] hover:bg-[#1e0000]">
                      <td className="px-4 py-3 text-white/30 text-sm">{i+1}</td>
                      <td className="px-4 py-3">
                        <Link href={`/wallet/${v.address}`} className="text-[#CC0000] font-mono text-xs hover:underline">
                          {v.address?.slice(0, 20)}...
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-sm text-yellow-400">{dvc(v.stake)} DVC</td>
                      <td className="px-4 py-3 text-sm">{v.reputation}</td>
                      <td className="px-4 py-3 text-sm">{v.blocks}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs ${v.active ? 'bg-green-900/50 text-green-400' : 'bg-red-900/50 text-red-400'}`}>
                          {v.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </section>

        {/* FOOTER */}
        <footer className="border-t border-[#1a0000] pt-6 text-center text-white/25 text-xs leading-relaxed space-y-1">
          <div className="flex items-center justify-center gap-2">
            <img src="/devilchain_logo.png" alt="" className="w-5 h-5 rounded" />
            <span>DevilChain Network Explorer — DVC/DVL</span>
          </div>
          <p>
            Powered by <b className="text-white/50">Devil One Pvt Ltd</b> · Built by{' '}
            <a href="https://nexuzy.in" className="text-[#CC0000] hover:underline" target="_blank" rel="noreferrer">Nexuzy Lab</a>
          </p>
          <p className="space-x-2">
            <a href="/docs" className="underline">Docs</a>
            <a href="http://localhost:3003/support" className="underline">Support</a>
            <a href="http://localhost:3003/network" className="underline">Networks</a>
            <a href="https://github.com/david0154/DevilChain" className="underline" target="_blank" rel="noreferrer">GitHub</a>
          </p>
        </footer>
      </div>
    </main>
  );
}
