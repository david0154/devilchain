'use client';

import { useEffect, useState } from 'react';
import { API, AI, SCAN, BRIDGE, apiBase } from '../../lib/services';

export default function NetworkPage() {
  const [net, setNet] = useState<any>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');

  useEffect(() => {
    fetch(`${apiBase()}/api/network`)
      .then((r) => r.json())
      .then((b) => setNet(b?.data ?? b))
      .catch((e) => setErr(e.message));
  }, []);

  const copy = async (label: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(label); setTimeout(() => setCopied(''), 1500); }
    catch { setErr('Clipboard blocked by the browser'); }
  };

  const rows: [string, string][] = net ? [
    ['Network name', net.chain_name ?? 'DevilChain'],
    ['Chain ID (text)', net.chain_id],
    ['Chain ID (numeric)', String(net.numeric_chain_id)],
    ['Chain ID (hex)', net.numeric_chain_id_hex],
    ['Currency symbol', net.symbol],
    ['Decimals', String(net.decimals)],
    ['RPC / JSON-RPC URL', net.json_rpc],
    ['REST API', net.rest_api],
    ['GraphQL', net.graphql],
    ['Explorer', net.explorer],
    ['Faucet', net.faucet ? 'enabled (testnet)' : 'disabled (mainnet)'],
  ] : [];

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white px-4 py-8">
      <div className="max-w-3xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000]">Network &amp; wallets</h1>
              <p className="text-white/30 text-xs">Add DevilChain to MetaMask / Trust Wallet, or use the REST API</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a href="/" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Wallet</a>
            <a href="/nft" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">NFT</a>
            <a href="/server" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Server</a>
          </div>
        </header>

        {err && <p className="text-red-400 text-xs">{err}</p>}
        {!net && !err && <p className="text-white/30 text-xs">Loading chain config…</p>}

        {net && (
          <>
            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <h2 className="font-bold text-sm mb-3">Chain configuration</h2>
              <div className="divide-y divide-[#220000] text-xs">
                {rows.map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-3 py-2">
                    <span className="text-white/40 flex-shrink-0 w-40">{k}</span>
                    <span className="font-mono break-all text-right flex-1">{v}</span>
                    <button onClick={() => copy(k, v)} className="text-[10px] text-[#CC0000] underline flex-shrink-0">
                      {copied === k ? 'copied' : 'copy'}
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-[#1a1200] border border-yellow-900 rounded-2xl p-5 text-xs text-yellow-200/90 space-y-2">
              <h2 className="font-bold text-yellow-300">Important: DevilChain is not an EVM chain</h2>
              <p>
                MetaMask and Trust Wallet can <b>add</b> this network and read chain id, block height,
                balances and transactions through the JSON-RPC facade. They cannot sign DevilChain
                transactions: keys here are Ed25519 and every transfer is signed in DevilWallet.
              </p>
              <p>
                Supported RPC methods: {(net.rpc_methods ?? []).join(', ')}.
                Everything else returns a clear &quot;not an EVM chain&quot; error.
              </p>
            </section>

            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 text-xs space-y-3">
              <h2 className="font-bold text-sm">MetaMask</h2>
              <ol className="list-decimal list-inside space-y-1 text-white/60">
                <li>Open MetaMask → Networks → <b>Add network</b> → <b>Add a network manually</b>.</li>
                <li>Network name: <code className="text-white/80">DevilChain {net.network_mode}</code></li>
                <li>New RPC URL: <code className="text-white/80">{net.json_rpc}</code></li>
                <li>Chain ID: <code className="text-white/80">{net.numeric_chain_id}</code> ({net.numeric_chain_id_hex})</li>
                <li>Currency symbol: <code className="text-white/80">{net.symbol}</code></li>
                <li>Block explorer URL: <code className="text-white/80">{net.explorer}</code> (optional)</li>
                <li>Save, then send/receive DVC with <a className="underline" href="/">DevilWallet</a>.</li>
              </ol>
              <h2 className="font-bold text-sm pt-2">Trust Wallet</h2>
              <ol className="list-decimal list-inside space-y-1 text-white/60">
                <li>Settings → <b>Manage networks</b> → <b>Add custom network</b>.</li>
                <li>Name / RPC URL / Chain ID / Symbol / Decimals exactly as above.</li>
                <li>Relay / explorer URL: <code className="text-white/80">{net.explorer}</code></li>
              </ol>
            </section>

            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 text-xs space-y-2">
              <h2 className="font-bold text-sm">Integrator endpoints</h2>
              <p className="text-white/50">Machine-readable handshake for wallets, exchanges and bridges:</p>
              <p><code className="text-white/80">{API}/api/chain/params</code> — consensus, fees, features</p>
              <p><code className="text-white/80">{API}/api/network</code> — this page&apos;s data</p>
              <p><code className="text-white/80">{API}/api/holders</code> · <code className="text-white/80">{API}/api/validators</code> · <code className="text-white/80">{API}/api/tokens</code></p>
              <p><code className="text-white/80">{AI}/trust/&lt;address&gt;</code> — public trust score 1-100</p>
              <p><code className="text-white/80">{BRIDGE}/chains</code> — bridge routes</p>
              <p><a className="underline text-[#CC0000]" href={`${SCAN}/docs`}>Full documentation →</a></p>
            </section>

            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 text-xs space-y-2">
              <h2 className="font-bold text-sm">This server</h2>
              <p className="text-white/50">
                Deployed on a VPS? <a className="underline text-[#CC0000]" href="/server">Server &amp; ports</a>{' '}
                auto-detects the public/LAN IP of this machine and lists every service with its working IP:port
                (node 8545, GraphQL 8546, AI 8547, storage 8548, bridge 8549, explorer 3000, social 3001, chat 3002,
                wallet 3003).
              </p>
            </section>
          </>
        )}

        <footer className="text-center text-white/25 text-[11px] pt-2 leading-relaxed">
          DevilChain — Powered by <b className="text-white/50">Devil One Pvt Ltd</b> · Built by{' '}
          <a className="underline" href="https://nexuzy.in" target="_blank" rel="noreferrer">Nexuzy Lab</a>
          <br />
          <a className="underline" href="/support">Support</a> · <a className="underline" href="/ai">AI Guard</a> ·{' '}
          <a className="underline" href="/bridge">Bridge</a> · <a className="underline" href="/server">Server &amp; ports</a>
        </footer>
      </div>
    </main>
  );
}
