'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface Message {
  id: string;
  from: string;
  to: string;
  text: string;
  timestamp: number;
}

const WALLET = process.env.NEXT_PUBLIC_WALLET_URL || 'http://localhost:3003';
const SELF_CALLBACK = 'http://localhost:3002/api/auth/callback';
const LOGIN_URL = `${WALLET}/login?app=chat&return=${encodeURIComponent(SELF_CALLBACK)}`;
const PEER_KEY = 'devilchat_peer';
const CONTACTS_KEY = 'devilchat_contacts';

export default function DevilChatPage() {
  const [me, setMe] = useState<string | null>(null);
  const [toAddr, setToAddr] = useState('');
  const [msgText, setMsgText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [contacts, setContacts] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setToAddr(localStorage.getItem(PEER_KEY) ?? '');
    try {
      setContacts(JSON.parse(localStorage.getItem(CONTACTS_KEY) ?? '[]'));
    } catch {}
    fetch('/api/auth/me', { cache: 'no-store' })
      .then(async (r) => (r.ok ? (await r.json()).address : null))
      .then(setMe)
      .catch(() => setMe(null));
  }, []);

  const selectPeer = (addr: string) => {
    const clean = addr.trim();
    setToAddr(clean);
    localStorage.setItem(PEER_KEY, clean);
  };

  const remember = (addr: string) => {
    const clean = addr.trim();
    if (!clean || contacts.includes(clean)) return;
    const next = [...contacts, clean];
    setContacts(next);
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(next));
  };

  const loadMessages = useCallback(async () => {
    if (!me || !toAddr.trim()) { setMessages([]); return; }
    try {
      const res = await fetch(`/api/messages?b=${encodeURIComponent(toAddr.trim())}`, { cache: 'no-store' });
      const body = await res.json();
      setMessages(body.messages ?? []);
      setError(res.status === 401 ? 'Session expired — sign in again' : (body.error ?? ''));
    } catch (e: any) {
      setError(e.message);
    }
  }, [me, toAddr]);

  useEffect(() => {
    loadMessages();
    const t = setInterval(loadMessages, 3000);
    return () => clearInterval(t);
  }, [loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async () => {
    if (!me) { window.location.href = LOGIN_URL; return; }
    if (!toAddr.trim() || !msgText.trim()) return;
    setSending(true);
    setError('');
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: toAddr.trim(), text: msgText }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'send failed');
      setMsgText('');
      remember(toAddr);
      await loadMessages();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setMe(null);
    setMessages([]);
  };

  return (
    <div className="flex h-screen bg-[#0D0D0D] text-white">
      {/* Sidebar */}
      <aside className="w-72 bg-[#111] border-r border-[#1a0000] flex flex-col">
        <div className="p-4 border-b border-[#1a0000] flex items-center gap-3">
          <img src="/devilchat_logo.png" alt="DevilChat" className="w-9 h-9 rounded-lg object-cover" />
          <div>
            <h1 className="text-[#CC0000] font-black leading-tight">DevilChat</h1>
            <p className="text-white/30 text-[11px]">Signed wallet-to-wallet chat</p>
          </div>
        </div>

        <div className="p-3 space-y-2 border-b border-[#1a0000]">
          {me ? (
            <>
              <p className="text-white/40 text-[11px]">Signed in as</p>
              <p className="text-white/70 text-[11px] font-mono break-all">{me}</p>
              <button onClick={logout} className="w-full text-[11px] bg-[#1a1a1a] border border-[#330000] py-1.5 rounded-lg hover:border-[#CC0000]">
                Sign out
              </button>
            </>
          ) : (
            <a href={LOGIN_URL} className="block text-center text-xs bg-[#CC0000] py-2 rounded-lg font-bold">
              Sign in with wallet
            </a>
          )}

          <label className="text-white/40 text-[11px] block pt-2">Chat with</label>
          <input
            value={toAddr}
            onChange={(e) => selectPeer(e.target.value)}
            placeholder="db1x… peer address"
            className="w-full bg-[#1a1a1a] border border-[#330000] rounded-lg px-3 py-2 text-[11px] text-white placeholder-white/20 focus:border-[#CC0000] focus:outline-none font-mono"
          />
        </div>

        <div className="flex-1 overflow-y-auto">
          {contacts.length === 0 && (
            <p className="text-white/25 text-[11px] px-4 py-3">Conversations appear here once you send a message.</p>
          )}
          {contacts.map((c) => (
            <button
              key={c}
              onClick={() => selectPeer(c)}
              className={`w-full text-left px-4 py-3 border-b border-[#1a0000] hover:bg-[#1a0000] transition-colors ${
                toAddr === c ? 'bg-[#1a0000] border-l-2 border-l-[#CC0000]' : ''
              }`}
            >
              <div className="text-white/70 text-[11px] font-mono truncate">{c}</div>
              <div className="text-white/30 text-[10px]">wallet-to-wallet</div>
            </button>
          ))}
        </div>

        <a href={WALLET} className="m-3 text-center text-xs bg-[#1d1d1d] border border-[#330000] py-2 rounded-lg hover:border-[#CC0000]">
          Open DevilWallet
        </a>
      </aside>

      {/* Chat */}
      <main className="flex-1 flex flex-col min-w-0">
        <header className="bg-[#111] border-b border-[#1a0000] px-6 py-4 flex items-center gap-3">
          <img src="/devilchain_logo.png" alt="" className="w-8 h-8 rounded-full object-cover" />
          <div className="min-w-0">
            <p className="text-white font-mono text-xs truncate">{toAddr || 'No peer selected'}</p>
            <p className="text-white/30 text-[11px]">Messages are stored as records on your own node</p>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {(!me || !toAddr) && (
            <div className="flex items-center justify-center h-full">
              <div className="text-center max-w-sm">
                <img src="/devilchat_logo.png" alt="" className="w-16 h-16 mx-auto rounded-2xl object-cover mb-4" />
                <p className="text-white/40 text-sm">
                  {me
                    ? 'Enter the wallet address you want to chat with. Messages sync every 3 seconds.'
                    : 'Sign in with DevilWallet to start an authenticated conversation.'}
                </p>
                {!me && (
                  <a href={LOGIN_URL} className="inline-block mt-4 bg-[#CC0000] px-5 py-2 rounded-xl text-sm font-bold">
                    Login with wallet
                  </a>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="bg-red-950/60 border border-red-800 text-red-300 rounded-xl px-4 py-2 text-xs">{error}</div>
          )}

          {messages.map((m) => {
            const mine = m.from === me;
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-xs lg:max-w-md px-4 py-3 rounded-2xl ${
                  mine ? 'bg-[#330000] border border-[#CC0000]/20' : 'bg-[#1a1a1a] border border-[#2a2a2a]'
                }`}>
                  <p className="text-white text-sm whitespace-pre-wrap break-words">{m.text}</p>
                  <p className="text-white/20 text-[10px] mt-1">
                    {new Date(m.timestamp).toLocaleTimeString()} · {mine ? 'you' : m.from.slice(0, 10)}…
                  </p>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        <div className="border-t border-[#1a0000] p-4">
          <div className="flex gap-3">
            <input
              value={msgText}
              onChange={(e) => setMsgText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && sendMessage()}
              placeholder={me ? 'Write a message…' : 'Sign in to chat…'}
              maxLength={2000}
              disabled={!me}
              className="flex-1 bg-[#1a1a1a] border border-[#330000] rounded-xl px-4 py-3 text-white placeholder-white/20 focus:border-[#CC0000] focus:outline-none text-sm disabled:opacity-50"
            />
            <button
              onClick={sendMessage}
              disabled={sending || !me}
              className="bg-[#CC0000] hover:bg-[#990000] text-white px-5 py-3 rounded-xl font-bold transition-colors disabled:opacity-50"
            >
              {sending ? '…' : 'Send'}
            </button>
          </div>
        </div>
      <footer className="text-center text-white/20 text-[11px] py-6 leading-relaxed border-t border-[#1a0000] mt-8">
        <div className="flex items-center justify-center gap-2 mb-1">
          <img src="/devilchain_logo.png" alt="" className="w-5 h-5 rounded" />
          <span>DevilChain</span>
        </div>
        Powered by <b className="text-white/40">Devil One Pvt Ltd</b> · Built by{' '}
        <a className="underline" href="https://nexuzy.in" target="_blank" rel="noreferrer">Nexuzy Lab</a>
        <br />
        <a className="underline" href="http://localhost:3003/support">Support</a> ·
        <a className="underline" href="http://localhost:3000/docs"> Docs</a> ·
        <a className="underline" href="http://localhost:3003/network"> Networks</a>
      </footer>
      </main>
    </div>
  );
}
