'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  apiGet, apiPost, addressFromPublicKey, decryptSeed, dvc, publicKeyFromSeed,
  signWithSeed, toMicro,
} from '../../lib/wallet';
import { SCAN } from '../../lib/services';

const VAULT_KEY = 'devilwallet_vault_v1';
type Key = { seed: string; pub: string; address: string };

export default function NftPage() {
  const [key, setKey] = useState<Key | null>(null);
  const [password, setPassword] = useState('');
  const [unlockErr, setUnlockErr] = useState('');

  const [all, setAll] = useState<any[]>([]);
  const [mine, setMine] = useState<any[]>([]);
  const [market, setMarket] = useState<any[]>([]);

  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [uri, setUri] = useState('');
  const [collection, setCollection] = useState('DevilChain');

  const [price, setPrice] = useState('10');
  const [to, setTo] = useState('');

  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const refresh = useCallback(async (address?: string) => {
    try {
      const a: any = await apiGet('/api/nft?limit=60');
      setAll(a.nfts ?? []);
      const m: any = await apiGet('/api/nft/market?limit=60');
      setMarket(m.listings ?? []);
      if (address) {
        const o: any = await apiGet(`/api/nft/owner/${address}`);
        setMine(o.nfts ?? []);
      }
    } catch (e: any) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const unlock = async () => {
    setUnlockErr('');
    try {
      const blob = localStorage.getItem(VAULT_KEY);
      if (!blob) throw new Error('No wallet on this device — create one on the Wallet page');
      const seed = await decryptSeed(blob, password);
      const pub = await publicKeyFromSeed(seed);
      const address = await addressFromPublicKey(pub);
      setKey({ seed, pub, address });
      await refresh(address);
    } catch (e: any) {
      setUnlockErr(e.message === 'Unsupported state or unable to authenticate data' ? 'Wrong password' : e.message);
    }
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setErr(''); setMsg('');
    try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(''); }
  };

  const mint = () => run('mint', async () => {
    if (!key) return;
    const ts = Math.floor(Date.now() / 1000);
    const sig = await signWithSeed(key.seed, `nft:mint:${name.trim()}:${uri.trim()}:${ts}`);
    const r: any = await apiPost('/api/nft/mint', {
      name: name.trim(), description: desc.trim(), uri: uri.trim(),
      collection: collection.trim(), timestamp: ts,
      public_key: key.pub, signature: sig,
    });
    setMsg(`Minted ${r.nft?.name} — id ${r.id}`);
    setName(''); setDesc(''); setUri('');
    await refresh(key.address);
  });

  const listForSale = (nft: any) => run(`list:${nft.id}`, async () => {
    if (!key) return;
    const micro = toMicro(price);
    const ts = Math.floor(Date.now() / 1000);
    const sig = await signWithSeed(key.seed, `nft:list:${nft.id}:${micro}:${ts}`);
    await apiPost('/api/nft/list', {
      id: nft.id, price: micro, timestamp: ts,
      public_key: key.pub, signature: sig,
    });
    setMsg(micro > 0 ? `${nft.name} listed for ${dvc(micro)} DVC` : `${nft.name} unlisted`);
    await refresh(key.address);
  });

  const transfer = (nft: any) => run(`xfer:${nft.id}`, async () => {
    if (!key) return;
    const dest = window.prompt('Send to which db1x… address?');
    if (!dest) return;
    const ts = Math.floor(Date.now() / 1000);
    const sig = await signWithSeed(key.seed, `nft:transfer:${nft.id}:${dest.trim()}:${ts}`);
    await apiPost('/api/nft/transfer', {
      id: nft.id, to: dest.trim(), timestamp: ts,
      public_key: key.pub, signature: sig,
    });
    setMsg(`Sent ${nft.name} to ${dest.trim()}`);
    await refresh(key.address);
  });

  const buy = (nft: any) => run(`buy:${nft.id}`, async () => {
    if (!key) return;
    const ts = Math.floor(Date.now() / 1000);
    const sig = await signWithSeed(key.seed, `nft:buy:${nft.id}:${ts}`);
    const r: any = await apiPost('/api/nft/buy', {
      id: nft.id, timestamp: ts, public_key: key.pub, signature: sig,
    });
    setMsg(`Bought ${r.nft?.name} for ${dvc(r.paid)} DVC (+${dvc(r.gas_fee)} gas)`);
    await refresh(key.address);
  });

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000]">DevilNFT</h1>
              <p className="text-white/30 text-xs">Mint, list and trade NFTs with DVC — on-chain, no EVM contracts</p>
            </div>
          </div>
          <div className="flex gap-2">
            <a href="/" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Wallet</a>
            <a href="/support" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Support</a>
          </div>
        </header>

        {msg && <div className="bg-green-950/60 border border-green-800 text-green-300 rounded-xl px-4 py-3 text-xs">✓ {msg}</div>}
        {err && <div className="bg-red-950/60 border border-red-800 text-red-300 rounded-xl px-4 py-3 text-xs">{err}</div>}

        {!key && (
          <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-2">
            <h2 className="font-bold text-sm">Unlock your wallet to mint</h2>
            <p className="text-white/35 text-xs">Signatures are made locally; only the signature is sent to the node.</p>
            <div className="flex gap-2">
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && unlock()}
                placeholder="Wallet password"
                className="flex-1 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm" />
              <button onClick={unlock} disabled={!password}
                className="bg-[#CC0000] px-4 rounded-xl text-sm font-bold disabled:opacity-50">Unlock</button>
            </div>
            {unlockErr && <p className="text-red-400 text-xs">{unlockErr}</p>}
          </section>
        )}

        {key && (
          <>
            <p className="text-white/30 text-[11px] font-mono">
              signing as {key.address.slice(0, 10)}…{key.address.slice(-6)}
            </p>

            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 space-y-3">
              <h2 className="font-bold text-sm">Mint an NFT</h2>
              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name"
                  className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2" />
                <input value={collection} onChange={(e) => setCollection(e.target.value)} placeholder="Collection"
                  className="bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2" />
                <input value={uri} onChange={(e) => setUri(e.target.value)} placeholder="Image / metadata URL (https:// or ipfs://)"
                  className="sm:col-span-2 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 font-mono text-xs" />
                <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={2} placeholder="Description (optional)"
                  className="sm:col-span-2 bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-xs" />
              </div>
              <button onClick={mint} disabled={!name.trim() || !uri.trim() || busy === 'mint'}
                className="bg-[#CC0000] px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-40">
                {busy === 'mint' ? 'Minting…' : 'Mint NFT'}
              </button>
            </section>

            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-sm">Your NFTs ({mine.length})</h2>
                <div className="flex items-center gap-2">
                  <input value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price DVC"
                    className="w-28 bg-[#1d1d1d] border border-[#330000] rounded-lg px-2 py-1 text-xs" />
                  <button onClick={() => refresh(key.address)} className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Refresh</button>
                </div>
              </div>
              {mine.length === 0 && <p className="text-white/25 text-xs">No NFTs yet — mint your first one above.</p>}
              <div className="space-y-2">
                {mine.map((n) => (
                  <div key={n.id} className="bg-[#1d1d1d] border border-[#2a0000] rounded-xl px-3 py-2 text-xs flex flex-wrap justify-between gap-2">
                    <div>
                      <p className="font-bold">{n.name} <span className="text-white/35 font-normal">{n.collection}</span></p>
                      <p className="text-white/25 font-mono">{n.id}</p>
                      <p className="text-white/40">
                        {n.for_sale ? `listed at ${dvc(n.price)} DVC` : 'not for sale'} · transfers {n.transfers}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => listForSale(n)} disabled={busy === `list:${n.id}`}
                        className="bg-[#151515] border border-[#330000] px-2 py-1 rounded-lg">
                        {n.for_sale ? 'Update price' : 'List for sale'}
                      </button>
                      <button onClick={() => transfer(n)} disabled={busy === `xfer:${n.id}`}
                        className="bg-[#151515] border border-[#330000] px-2 py-1 rounded-lg">Send</button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
          <h2 className="font-bold text-sm mb-3">Marketplace ({market.length})</h2>
          {market.length === 0 && <p className="text-white/25 text-xs">Nothing listed yet.</p>}
          <div className="space-y-2">
            {market.map((n) => (
              <div key={n.id} className="bg-[#1d1d1d] border border-[#2a0000] rounded-xl px-3 py-2 text-xs flex justify-between gap-3 items-center">
                <div className="min-w-0">
                  <p className="font-bold truncate">{n.name} <span className="text-white/35 font-normal">{n.collection}</span></p>
                  <p className="text-white/25 font-mono truncate">{n.owner}</p>
                  <a href={n.uri} target="_blank" rel="noreferrer" className="text-[#CC0000] underline truncate block">{n.uri}</a>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-green-400 font-bold">{dvc(n.price)} DVC</p>
                  <button onClick={() => buy(n)} disabled={!key || busy === `buy:${n.id}` || n.owner === key?.address}
                    className="mt-1 bg-[#CC0000] px-3 py-1 rounded-lg font-bold disabled:opacity-40">
                    {n.owner === key?.address ? 'Yours' : busy === `buy:${n.id}` ? 'Buying…' : 'Buy'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
          <h2 className="font-bold text-sm mb-3">All NFTs ({all.length})</h2>
          <div className="grid sm:grid-cols-2 gap-2">
            {all.map((n) => (
              <a key={n.id} href={`${SCAN}/nft/${n.id}`} className="bg-[#1d1d1d] border border-[#2a0000] rounded-xl px-3 py-2 text-xs block">
                <p className="font-bold truncate">{n.name}</p>
                <p className="text-white/30 font-mono truncate">{n.owner}</p>
              </a>
            ))}
          </div>
        </section>

        <footer className="text-center text-white/25 text-[11px] pt-2 leading-relaxed">
          DevilNFT — Powered by <b className="text-white/50">Devil One Pvt Ltd</b> · Built by{' '}
          <a className="underline" href="https://nexuzy.in" target="_blank" rel="noreferrer">Nexuzy Lab</a>
        </footer>
      </div>
    </main>
  );
}
