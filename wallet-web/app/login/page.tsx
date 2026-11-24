'use client';

import { useEffect, useState } from 'react';
import {
  addressFromPublicKey, decryptSeed, publicKeyFromSeed, signWithSeed,
} from '../../lib/wallet';

const VAULT_KEY = 'devilwallet_vault_v1';

const APPS: Record<string, { name: string; callback: string }> = {
  social: { name: 'DevilSocial', callback: 'http://localhost:3001/api/auth/callback' },
  chat: { name: 'DevilChat', callback: 'http://localhost:3002/api/auth/callback' },
};

export default function LoginPage() {
  const [app, setApp] = useState('social');
  const [hasVault, setHasVault] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('app') ?? 'social';
    if (APPS[requested]) setApp(requested);
    setHasVault(!!localStorage.getItem(VAULT_KEY));
  }, []);

  const signIn = async () => {
    setBusy(true);
    setError('');
    try {
      const blob = localStorage.getItem(VAULT_KEY);
      if (!blob) throw new Error('No wallet on this device — create one first');

      const seed = await decryptSeed(blob, password);
      const pub = await publicKeyFromSeed(seed);
      const address = await addressFromPublicKey(pub);
      const ts = Math.floor(Date.now() / 1000);
      const sig = await signWithSeed(seed, `login:${address}:${ts}`);

      const params = new URLSearchParams(window.location.search);
      const target = params.get('return') || APPS[app].callback;
      const url = `${target}?address=${address}&pk=${pub}&ts=${ts}&sig=${sig}`;
      window.location.href = url;
    } catch (e: any) {
      setError(e.message === 'Unsupported state or unable to authenticate data'
        ? 'Wrong password'
        : e.message);
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white flex items-center justify-center px-4">
      <div className="w-full max-w-md bg-[#151515] border border-[#2a0000] rounded-2xl p-6">
        <div className="flex items-center gap-3 mb-4">
          <img src="/devilwallet_logo.png" alt="DevilWallet" className="w-10 h-10 rounded-xl object-cover" />
          <div>
            <h1 className="font-black text-[#CC0000]">Sign in with DevilWallet</h1>
            <p className="text-white/30 text-xs">Signature login — no password leaves this device</p>
          </div>
        </div>

        <label className="text-white/40 text-xs">Application</label>
        <div className="grid grid-cols-2 gap-2 mt-1 mb-4">
          {Object.entries(APPS).map(([key, meta]) => (
            <button
              key={key}
              onClick={() => setApp(key)}
              className={`py-2 rounded-xl text-sm border ${
                app === key
                  ? 'bg-[#330000] border-[#CC0000] text-white'
                  : 'bg-[#1d1d1d] border-[#330000] text-white/60'
              }`}
            >
              {meta.name}
            </button>
          ))}
        </div>

        {!hasVault ? (
          <div className="space-y-3">
            <p className="text-white/50 text-sm">
              No wallet found on this device. Create or import one first, then come back to sign in.
            </p>
            <a href="/" className="block text-center bg-[#CC0000] py-2.5 rounded-xl font-bold text-sm">
              Open DevilWallet
            </a>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="text-white/40 text-xs">Wallet password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && signIn()}
              placeholder="Unlock your vault"
              className="w-full bg-[#1d1d1d] border border-[#330000] rounded-xl px-3 py-2 text-sm focus:border-[#CC0000] focus:outline-none"
            />
            <button
              onClick={signIn}
              disabled={busy || !password}
              className="w-full bg-[#CC0000] hover:bg-[#990000] py-2.5 rounded-xl font-bold text-sm disabled:opacity-50"
            >
              {busy ? 'Signing…' : `Sign in to ${APPS[app].name}`}
            </button>
            <p className="text-white/25 text-[11px]">
              DevilWallet signs <code className="text-white/40">login:&lt;address&gt;:&lt;timestamp&gt;</code>{' '}
              with your Ed25519 key. The app verifies it and sets its own session cookie.
            </p>
          </div>
        )}

        {error && (
          <div className="mt-3 bg-red-950/60 border border-red-800 text-red-300 rounded-xl px-3 py-2 text-xs">
            {error}
          </div>
        )}
      </div>
    </main>
  );
}
