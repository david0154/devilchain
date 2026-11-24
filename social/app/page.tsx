'use client';

import { useCallback, useEffect, useState } from 'react';

interface Post {
  id: string;
  author: string;
  content: string;
  likes: number;
  timestamp: number;
}

const WALLET = process.env.NEXT_PUBLIC_WALLET_URL || 'http://localhost:3003';
const WALLET_LOGIN = (app: string, returnTo: string) =>
  `${WALLET}/login?app=${app}&return=${encodeURIComponent(returnTo)}`;
const SELF_CALLBACK = 'http://localhost:3001/api/auth/callback';

export default function DevilSocialPage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [content, setContent] = useState('');
  const [me, setMe] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [storageErr, setStorageErr] = useState('');

  const loadMe = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      const body = await res.json();
      setMe(res.ok ? body.address : null);
    } catch {
      setMe(null);
    } finally {
      setChecked(true);
    }
  }, []);

  const loadPosts = useCallback(async () => {
    try {
      const res = await fetch('/api/posts', { cache: 'no-store' });
      const body = await res.json();
      setPosts(body.posts ?? []);
      setStorageErr(body.error ?? '');
    } catch (e: any) {
      setStorageErr(e.message);
    }
  }, []);

  useEffect(() => {
    loadMe();
    loadPosts();
    const t = setInterval(loadPosts, 5000);
    return () => clearInterval(t);
  }, [loadMe, loadPosts]);

  const createPost = async () => {
    if (!content.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'post failed');
      setContent('');
      await loadPosts();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const likePost = async (id: string) => {
    if (!me) {
      window.location.href = WALLET_LOGIN('social', SELF_CALLBACK);
      return;
    }
    setPosts((prev) => prev.map((p) => (p.id === id ? { ...p, likes: p.likes + 1 } : p)));
    await fetch('/api/posts/like', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ post_id: id }),
    }).catch(() => {});
    loadPosts();
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setMe(null);
  };

  const login = () => {
    window.location.href = WALLET_LOGIN('social', SELF_CALLBACK);
  };

  return (
    <div className="min-h-screen bg-[#0D0D0D] text-white">
      <header className="bg-[#111] border-b border-[#CC0000]/30 sticky top-0 z-50">
        <div className="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/devilsocial_logo.png" alt="DevilSocial" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000] leading-tight">DevilSocial</h1>
              <p className="text-white/30 text-xs">Signed posts on DevilStorage</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {me ? (
              <>
                <span className="text-[11px] font-mono text-white/40 hidden sm:inline">
                  {me.slice(0, 12)}…
                </span>
                <button onClick={logout} className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg hover:border-[#CC0000]">
                  Sign out
                </button>
              </>
            ) : (
              <button onClick={login} className="text-xs bg-[#CC0000] px-3 py-1.5 rounded-lg font-bold">
                Sign in with wallet
              </button>
            )}
            <a href={WALLET} className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg hover:border-[#CC0000]">
              Wallet
            </a>
          </div>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-4">
        {/* Identity / login */}
        {!me && (
          <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-4 text-sm">
            <p className="text-white/70 font-semibold">Sign in with DevilWallet</p>
            <p className="text-white/40 text-xs mt-1">
              DevilSocial verifies an Ed25519 signature from your wallet — no password is sent
              to this server. Your address authorises each post and like.
            </p>
            <button
              onClick={login}
              disabled={!checked}
              className="mt-3 bg-[#CC0000] hover:bg-[#990000] text-white px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50"
            >
              Login with wallet
            </button>
          </div>
        )}

        {me && (
          <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-4">
            <p className="text-white/40 text-xs">Signed in as</p>
            <p className="text-white font-mono text-xs mt-1 break-all">{me}</p>
            <p className="text-white/25 text-[11px] mt-2">
              Your posts are JSON records in DevilStorage, attributed to this wallet.
            </p>
          </div>
        )}

        {/* Compose */}
        <div className="bg-[#151515] border border-[#2a0000] rounded-2xl p-4">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={me ? "What's happening on DevilChain?" : 'Sign in with your wallet to post…'}
            rows={3}
            maxLength={1000}
            disabled={!me}
            className="w-full bg-transparent text-white placeholder-white/20 resize-none focus:outline-none text-sm disabled:cursor-not-allowed"
          />
          <div className="flex justify-between items-center mt-3">
            <span className="text-white/20 text-xs">{content.length}/1000</span>
            <button
              onClick={createPost}
              disabled={loading || !me}
              className="bg-[#CC0000] hover:bg-[#990000] text-white px-5 py-2 rounded-xl text-sm font-bold transition-colors disabled:opacity-50"
            >
              {loading ? 'Posting…' : 'Post'}
            </button>
          </div>
        </div>

        {(error || storageErr) && (
          <div className="bg-red-950/60 border border-red-800 text-red-300 rounded-xl px-4 py-3 text-xs">
            {error || storageErr}
          </div>
        )}

        {posts.length === 0 && !error && (
          <p className="text-white/30 text-sm text-center py-10">No posts yet — write the first one.</p>
        )}

        {posts.map((post) => (
          <div key={post.id} className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
            <div className="flex items-start gap-3">
              <img src="/devilchain_logo.png" alt="" className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start gap-3">
                  <p className="text-white/60 font-mono text-xs truncate">
                    {post.author}
                    {me === post.author && <span className="text-[#CC0000]"> · you</span>}
                  </p>
                  <p className="text-white/20 text-xs flex-shrink-0">
                    {new Date(post.timestamp).toLocaleString()}
                  </p>
                </div>
                <p className="text-white mt-2 text-sm leading-relaxed whitespace-pre-wrap break-words">{post.content}</p>
                <div className="flex items-center gap-6 mt-3">
                  <button
                    onClick={() => likePost(post.id)}
                    className="flex items-center gap-1 text-white/30 hover:text-[#CC0000] transition-colors text-xs"
                  >
                    <span>❤️</span> <span>{post.likes}</span>
                  </button>
                  <span className="text-white/20 text-[11px] font-mono">record {post.id.slice(0, 10)}…</span>
                </div>
              </div>
            </div>
          </div>
        ))}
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
      </div>
    </div>
  );
}
