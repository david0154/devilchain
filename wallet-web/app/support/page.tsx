'use client';

import { useState } from 'react';
import { AI, API, SCAN, aiBase } from '../../lib/services';

const FAQ: [string, string][] = [
  ['My transfer says it failed / nothing arrived',
   'Check the tx hash and status in DevilScan. Treasury payouts and normal transfers both carry a real hash, gas fee and confirmed status. If the node rejected it, the wallet shows the exact error.'],
  ['"This wallet is not the node admin"',
   'The browser vault holds a different key than the one set as DEV_ADMIN_PUBKEY on the node. Unlock the admin wallet, or set your public key in docker/.env and restart the node. The page never displays the full key.'],
  ['2FA asked for a code I do not have',
   'The secret lives on the node. If you lost the authenticator, disable 2FA with a current code, or reset the secret file in the chain data volume as an operator.'],
  ['Which network / chain id do I use?',
   'Testnet: devl-testnet-1 (numeric 18545). Mainnet: devl-mainnet-1 (numeric 18546). Full add-to-wallet steps are on the Network page.'],
  ['Is DevilChain EVM compatible?',
   'No. Wallets can add the network and read it through the JSON-RPC facade, but transactions are Ed25519 and signed in DevilWallet.'],
  ['How do I get DVC on testnet?',
   'Use the faucet on the wallet page (6 h cooldown per address). Mainnet has no faucet.'],
  ['A wallet asked me for my seed phrase',
   'Never share it. Report that address so the AI trust score drops for everyone.'],
];

export default function SupportPage() {
  const [open, setOpen] = useState<number | null>(0);
  const [address, setAddress] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const report = async () => {
    setMsg(''); setErr('');
    try {
      const res = await fetch(`${aiBase()}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: address.trim(), reason: reason.trim(), reporter: 'wallet-support' }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.detail || 'Report failed');
      setMsg(`Report recorded for ${body.address} (${body.reports} total). It lowers the wallet's trust score.`);
      setAddress(''); setReason('');
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white px-4 py-8">
      <div className="max-w-3xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000]">Support</h1>
              <p className="text-white/30 text-xs">Answers, safety reporting and contact</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a href="/" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Wallet</a>
            <a href="/network" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Network</a>
          </div>
        </header>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl divide-y divide-[#220000]">
          {FAQ.map(([q, a], i) => (
            <div key={q} className="p-4">
              <button onClick={() => setOpen(open === i ? null : i)} className="w-full text-left text-sm font-bold flex justify-between gap-3">
                <span>{q}</span>
                <span className="text-[#CC0000]">{open === i ? '−' : '+'}</span>
              </button>
              {open === i && <p className="text-white/50 text-xs mt-2 leading-relaxed">{a}</p>}
            </div>
          ))}
        </section>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
          <h2 className="font-bold text-sm">Report a scam wallet</h2>
          <p className="text-white/40 text-xs">
            Reports are stored by DevilGuard AI and lower that address&apos;s public trust score.
            Include what happened — never your seed phrase or password.
          </p>
          <input value={address} onChange={(e) => setAddress(e.target.value.trim())}
            placeholder="Wallet address (db1x…)"
            className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-xs font-mono" />
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3}
            placeholder="What happened? (e.g. asked for seed phrase, fake airdrop, honeypot)"
            className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-xs" />
          <button onClick={report} disabled={!address || reason.trim().length < 4}
            className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
            Submit report
          </button>
          {msg && <p className="text-green-400 text-xs">✓ {msg}</p>}
          {err && <p className="text-red-400 text-xs">{err}</p>}
        </section>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 text-xs space-y-2">
          <h2 className="font-bold text-sm">Contact</h2>
          <p className="text-white/50">
            Operator: <a className="underline" href="https://nexuzy.in" target="_blank" rel="noreferrer">Nexuzy Lab</a> ·
            Powered by <b className="text-white/70">Devil One Pvt Ltd</b>
          </p>
          <p className="text-white/40">
            Node status: <a className="underline" href={`${API}/api/status`}>{API}/api/status</a> ·
            Explorer: <a className="underline" href={SCAN}>{SCAN}</a> ·
            AI status: <a className="underline" href={`${AI}/summary`}>{AI}/summary</a>
          </p>
        </section>
      </div>
    </main>
  );
}
