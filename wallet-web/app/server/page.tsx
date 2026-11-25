'use client';

import { useCallback, useEffect, useState } from 'react';

type Endpoint = { host: string; url: string };

type Service = {
  id: string;
  name: string;
  kind: 'api' | 'app';
  port: number;
  path: string;
  url: string;
  localUrl: string;
  urls: Endpoint[];
  up: boolean;
  status: number | null;
  latencyMs: number | null;
};

type ServerInfo = {
  host: string;
  publicIp: string | null;
  requestHost: string | null;
  lanIps: string[];
  hosts: string[];
  behindProxy: boolean;
  services: Service[];
  generatedAt: string;
};

export default function ServerPage() {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const res = await fetch('/api/server-info', { cache: 'no-store' });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
      setInfo(body);
    } catch (e: any) {
      setErr(e.message || 'Could not detect this server');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      setErr('Clipboard blocked by the browser — select the address manually');
    }
  };

  const upCount = info?.services.filter((s) => s.up).length ?? 0;

  return (
    <main className="min-h-screen bg-[#0D0D0D] text-white px-4 py-8">
      <div className="max-w-4xl mx-auto space-y-4">
        <header className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <img src="/devilchain_logo.png" alt="" className="w-10 h-10 rounded-xl object-cover" />
            <div>
              <h1 className="font-black text-[#CC0000]">Server &amp; ports</h1>
              <p className="text-white/30 text-xs">
                Auto-detected host IP and every DevilChain service port on this deployment
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <a href="/" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Wallet</a>
            <a href="/network" className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg">Network</a>
            <button
              onClick={load}
              disabled={loading}
              className="text-xs bg-[#1d1d1d] border border-[#330000] px-3 py-1.5 rounded-lg disabled:opacity-40"
            >
              {loading ? 'Detecting…' : 'Re-detect'}
            </button>
          </div>
        </header>

        {err && <p className="text-red-400 text-xs">{err}</p>}
        {!info && loading && <p className="text-white/30 text-xs">Detecting this server&apos;s IP and open ports…</p>}

        {info && (
          <>
            <section className="bg-gradient-to-br from-[#1a0000] to-[#111] border border-[#330000] rounded-3xl p-5">
              <p className="text-white/40 text-[11px] uppercase tracking-widest">Detected server IP</p>
              <div className="flex items-center gap-3 flex-wrap mt-1">
                <p className="text-3xl font-black font-mono break-all">{info.host}</p>
                <button
                  onClick={() => copy(info.host)}
                  className="text-[10px] text-[#CC0000] underline"
                >
                  {copied === info.host ? 'copied' : 'copy'}
                </button>
                <span className={`text-[10px] px-2 py-0.5 rounded-full border ${
                  upCount > 0
                    ? 'border-green-800 bg-green-900/40 text-green-300'
                    : 'border-red-900 bg-red-900/40 text-red-300'
                }`}>
                  {upCount}/{info.services.length} services up
                </span>
              </div>

              <div className="mt-4 grid gap-2 text-[11px]">
                <div className="flex gap-2 flex-wrap items-center">
                  <span className="text-white/35 w-28 flex-shrink-0">Public IP</span>
                  {info.publicIp ? (
                    <code className="bg-[#1d1d1d] border border-[#2a0000] rounded px-2 py-0.5">{info.publicIp}</code>
                  ) : (
                    <span className="text-white/30">not reachable / not published</span>
                  )}
                </div>
                <div className="flex gap-2 flex-wrap items-center">
                  <span className="text-white/35 w-28 flex-shrink-0">LAN interfaces</span>
                  {info.lanIps.length ? (
                    info.lanIps.map((ip) => (
                      <code key={ip} className="bg-[#1d1d1d] border border-[#2a0000] rounded px-2 py-0.5">{ip}</code>
                    ))
                  ) : (
                    <span className="text-white/30">none reported</span>
                  )}
                </div>
                <div className="flex gap-2 flex-wrap items-center">
                  <span className="text-white/35 w-28 flex-shrink-0">Request host</span>
                  <code className="bg-[#1d1d1d] border border-[#2a0000] rounded px-2 py-0.5">
                    {info.requestHost ?? 'unknown'}
                  </code>
                  {info.behindProxy && <span className="text-white/25">via reverse proxy / tunnel</span>}
                </div>
                <div className="flex gap-2 flex-wrap items-center">
                  <span className="text-white/35 w-28 flex-shrink-0">Checked</span>
                  <span className="text-white/40">{new Date(info.generatedAt).toLocaleString()}</span>
                </div>
              </div>

              {info.host === 'localhost' && (
                <p className="mt-4 text-[11px] text-yellow-200/80 bg-[#1a1200] border border-yellow-900 rounded-xl p-3">
                  Only loopback was detected. If this runs on a VPS, open the wallet through the server IP
                  (or a domain) and press <b>Re-detect</b> — the page reads the address you used.
                </p>
              )}
            </section>

            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5">
              <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
                <h2 className="font-bold text-sm">Services, IPs and ports</h2>
                <label className="flex items-center gap-2 text-[11px] text-white/40 select-none cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAll}
                    onChange={(e) => setShowAll(e.target.checked)}
                    className="accent-[#CC0000]"
                  />
                  show every detected IP
                </label>
              </div>

              <div className="space-y-2">
                {info.services.map((svc) => (
                  <div key={svc.id} className="bg-[#111] border border-[#220000] rounded-xl p-3">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full flex-shrink-0 ${
                            svc.up ? 'bg-green-400' : 'bg-red-500'
                          }`}
                          title={svc.up ? 'reachable' : 'not reachable from this server'}
                        />
                        <span className="text-xs font-bold truncate">{svc.name}</span>
                        <span className="text-[10px] text-white/30 uppercase">{svc.kind}</span>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <code className="text-[11px] bg-[#1d1d1d] border border-[#2a0000] rounded px-2 py-0.5 text-[#CC0000]">
                          :{svc.port}
                        </code>
                        {svc.up ? (
                          <span className="text-[10px] text-green-300">
                            up{svc.latencyMs !== null ? ` · ${svc.latencyMs} ms` : ''}
                          </span>
                        ) : (
                          <span className="text-[10px] text-white/30">
                            not reachable{svc.status ? ` · HTTP ${svc.status}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      <a
                        href={svc.url}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono text-[11px] text-white/80 underline break-all"
                      >
                        {svc.url}
                      </a>
                      <button onClick={() => copy(svc.url)} className="text-[10px] text-[#CC0000] underline">
                        {copied === svc.url ? 'copied' : 'copy'}
                      </button>
                    </div>

                    {showAll && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {svc.urls.map((endpoint) => (
                          <button
                            key={endpoint.host}
                            onClick={() => copy(endpoint.url)}
                            className="text-[10px] bg-[#1d1d1d] border border-[#2a0000] rounded px-2 py-0.5 hover:border-[#CC0000] font-mono"
                            title="copy this URL"
                          >
                            {endpoint.url}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-[#151515] border border-[#2a0000] rounded-2xl p-5 text-[11px] space-y-2">
              <h2 className="font-bold text-sm">Using this on a VPS</h2>
              <p className="text-white/50">
                Every service listens on <code className="text-white/80">0.0.0.0</code> inside the stack, so the
                ports above are the ones to open in the firewall (or your cloud security group):
              </p>
              <p className="text-white/70 font-mono break-all">
                8545 8546 8547 8548 8549 3000 3001 3002 3003
              </p>
              <p className="text-white/50">
                Run <code className="text-white/80">bash docker/start.sh status</code> on the server for the same
                detection from the terminal — it prints the public IP, LAN IP and every service URL.
              </p>
            </section>
          </>
        )}

        <footer className="text-center text-white/25 text-[11px] pt-2 leading-relaxed">
          DevilChain — Powered by <b className="text-white/50">Devil One Pvt Ltd</b> · Built by{' '}
          <a className="underline" href="https://nexuzy.in" target="_blank" rel="noreferrer">Nexuzy Lab</a>
          <br />
          <a className="underline" href="/support">Support</a> · <a className="underline" href="/network">Network</a>
        </footer>
      </div>
    </main>
  );
}
