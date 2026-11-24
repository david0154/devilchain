'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiGet, dvc } from '../../lib/api';

// Matches README tokenomics: 70% pre-minted at genesis + 30% mining emission
const ALLOC = [
  { label: 'Ecosystem Growth', pct: 20, amount: '200,000,000', color: '#f59e0b', wallet: 'db1xecosystem' },
  { label: 'DAO Treasury',     pct: 15, amount: '150,000,000', color: '#60a5fa', wallet: 'db1xdao_treasury' },
  { label: 'Dev Fund',         pct: 10, amount: '100,000,000', color: '#34d399', wallet: 'db1xdev_nexuzy_lab_david0154_00000000' },
  { label: 'Mining Rewards',   pct: 10, amount: '100,000,000', color: '#CC0000', wallet: 'db1xmining_pool_devilchain_000000000' },
  { label: 'Investors',        pct:  5, amount:  '50,000,000', color: '#fb923c', wallet: 'db1xinvestors' },
  { label: 'Community',        pct:  5, amount:  '50,000,000', color: '#f472b6', wallet: 'db1xcommunity' },
  { label: 'Marketing',        pct:  5, amount:  '50,000,000', color: '#a78bfa', wallet: 'db1xmarketing_fund_devilchain_000000' },
  { label: 'Mining Emission',  pct: 30, amount: '300,000,000', color: '#22d3ee', wallet: 'minted per block' },
];

export default function CoinPage() {
  const [coin, setCoin] = useState<any>(null);

  useEffect(() => {
    apiGet('/api/coin').then(setCoin).catch(() => {});
  }, []);

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white">
      <header className="bg-[#111] border-b border-[#CC0000]/40 px-6 py-4 flex items-center gap-3">
        <Link href="/" className="text-[#CC0000] font-black text-xl">DevilScan</Link>
        <span className="text-white/20">/</span>
        <span className="text-white/50">DevilCoin (DVC/DVL)</span>
      </header>
      <div className="max-w-4xl mx-auto px-6 py-8">
        <div className="flex items-center gap-4 mb-8">
          <img src="/devilcoin_logo.png" alt="DevilCoin" className="w-16 h-16 rounded-full object-cover" />
          <div>
            <h1 className="text-3xl font-black">DevilCoin <span className="text-[#CC0000]">DVC</span></h1>
            <p className="text-white/40">Native coin of DevilChain Network · Exchange ticker: DVL</p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10">
          {[
            { label: 'Total Supply',  value: '1,000,000,000 DVC' },
            { label: 'Decimals',      value: coin?.decimals ?? 6 },
            { label: 'Block Reward',  value: coin ? `${dvc(coin.block_reward)} DVC` : '50 DVC' },
            { label: 'Min Gas Fee',   value: coin ? `${dvc(coin.min_gas_fee)} DVC` : '0.01 DVC' },
            { label: 'Min Stake',     value: coin ? `${dvc(coin.min_stake)} DVC` : '100 DVC' },
            { label: 'Consensus',     value: 'DHP (PoS+µPoW+AI)' },
            { label: 'Block Time',    value: '3 seconds' },
            { label: 'Fee Split',     value: coin ? `Miner ${coin.fee_split?.miner}` : 'Miner 55%' },
          ].map(s => (
            <div key={s.label} className="bg-[#151515] border border-[#2a0000] rounded-2xl p-4">
              <p className="text-white/30 text-xs mb-1">{s.label}</p>
              <p className="text-[#CC0000] font-bold">{String(s.value)}</p>
            </div>
          ))}
        </div>

        <h2 className="text-white font-bold mb-4">Token Allocation</h2>
        <div className="bg-[#151515] border border-[#2a0000] rounded-2xl overflow-hidden mb-8">
          {ALLOC.map(a => (
            <div key={a.label} className="flex items-center gap-4 px-6 py-4 border-b border-[#1a0000] last:border-0">
              <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ background: a.color }} />
              <div className="flex-1">
                <div className="flex justify-between mb-1">
                  <span className="text-white/80 text-sm">{a.label}</span>
                  <span className="font-bold" style={{ color: a.color }}>{a.pct}%</span>
                </div>
                <div className="h-1.5 bg-[#1a0000] rounded-full">
                  <div className="h-full rounded-full" style={{ width: `${a.pct * 2.86}%`, background: a.color }} />
                </div>
                <div className="flex justify-between mt-1">
                  {a.wallet.startsWith('db1x') ? (
                    <Link href={`/wallet/${a.wallet}`} className="text-white/30 text-xs font-mono hover:text-[#CC0000]">
                      {a.wallet}
                    </Link>
                  ) : (
                    <span className="text-white/30 text-xs font-mono">{a.wallet}</span>
                  )}
                  <span className="text-white/30 text-xs">{a.amount} DVC</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <h2 className="text-white font-bold mb-4">How to Get DVC</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { title: '⛏️ Mine', desc: 'Run a DevilChain node (MINING_ENABLED=true). Earn 50 DVC per block.' },
            { title: '🪙 Stake', desc: 'Stake 100+ DVC as a validator. Receive 55% of every block fee.' },
            { title: '🚰 Faucet', desc: 'Get 100 DVC per call on testnet via POST /api/faucet.' },
          ].map(c => (
            <div key={c.title} className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <p className="text-xl mb-2">{c.title}</p>
              <p className="text-white/40 text-sm">{c.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
