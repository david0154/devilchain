import { NextResponse } from 'next/server';
import os from 'node:os';

export const dynamic = 'force-dynamic';

/**
 * GET /api/server-info
 *
 * Detects the machine this DevilWallet runs on and reports every DevilChain
 * service with the address and port it is reachable on.
 *
 * - public IP: request headers (x-forwarded-for / x-real-ip) or a short
 *   lookup against a public echo service
 * - LAN IPs:  os.networkInterfaces() of the host/container
 * - ports:    the product stack (8545-8549 API services, 3000-3003 web apps)
 * - health:   server-side probe of the internal service URLs (docker DNS)
 */

type ServiceDef = {
  id: string;
  name: string;
  port: number;
  path: string;
  env: string[];
  kind: 'api' | 'app';
};

const SERVICES: ServiceDef[] = [
  { id: 'node', name: 'DevilChain Node (REST API)', port: 8545, path: '/api/status', env: ['NODE_API'], kind: 'api' },
  { id: 'graphql', name: 'DevilChain GraphQL', port: 8546, path: '/graphql', env: ['GRAPHQL_API'], kind: 'api' },
  { id: 'ai', name: 'DevilGuard AI', port: 8547, path: '/health', env: ['AI_API'], kind: 'api' },
  { id: 'storage', name: 'DevilStorage', port: 8548, path: '/stats', env: ['STORAGE_API'], kind: 'api' },
  { id: 'bridge', name: 'DevilBridge', port: 8549, path: '/health', env: ['BRIDGE_API'], kind: 'api' },
  { id: 'scan', name: 'DevilScan Explorer', port: 3000, path: '/', env: ['SCAN_API'], kind: 'app' },
  { id: 'social', name: 'DevilSocial', port: 3001, path: '/', env: ['SOCIAL_API'], kind: 'app' },
  { id: 'chat', name: 'DevilChat', port: 3002, path: '/', env: ['CHAT_API'], kind: 'app' },
  { id: 'wallet', name: 'DevilWallet', port: 3003, path: '/', env: ['WALLET_API'], kind: 'app' },
];

function isPrivateIp(ip: string): boolean {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return true;
  const [a, b] = ip.split('.').map(Number);
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function lanAddresses(): string[] {
  const found: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const iface of list ?? []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      // 172.16/12 is the Docker bridge range: the container's own address,
      // not an address anyone can reach the deployment on.
      const [a, b] = iface.address.split('.').map(Number);
      if (a === 172 && b >= 16 && b <= 31) continue;
      found.push(iface.address);
    }
  }
  return Array.from(new Set(found));
}

async function lookupPublicIp(): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch('https://api.ipify.org', { cache: 'no-store', signal: controller.signal });
    if (!res.ok) return '';
    const ip = (await res.text()).trim();
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ip : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function probe(base: string, path: string): Promise<{ up: boolean; latencyMs: number | null; status: number | null }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  const started = Date.now();
  try {
    const res = await fetch(`${base}${path}`, { cache: 'no-store', signal: controller.signal });
    return { up: res.status < 500, latencyMs: Date.now() - started, status: res.status };
  } catch {
    return { up: false, latencyMs: null, status: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const forwarded = (request.headers.get('x-forwarded-for') ?? '').split(',')[0]?.trim();
  const realIp = (request.headers.get('x-real-ip') ?? '').trim();
  const requestHost = (request.headers.get('host') ?? '').split(':')[0].trim();

  const headerIp = [forwarded, realIp].find((ip) => ip && !isPrivateIp(ip)) || '';
  const publicIp = headerIp || (await lookupPublicIp());
  const lanIps = lanAddresses();

  const hosts = Array.from(
    new Set(
      [publicIp, ...lanIps, requestHost].filter(
        (ip) => ip && ip !== 'localhost' && ip !== '127.0.0.1' && ip !== '0.0.0.0'
      )
    )
  );
  const primaryHost = hosts[0] ?? requestHost ?? 'localhost';

  const services = await Promise.all(
    SERVICES.map(async (svc) => {
      const internal =
        svc.env.map((key) => process.env[key]).find((value) => value && value.trim()) ||
        `http://127.0.0.1:${svc.port}`;
      const health = await probe(internal, svc.path);
      return {
        id: svc.id,
        name: svc.name,
        kind: svc.kind,
        port: svc.port,
        path: svc.path,
        url: `http://${primaryHost}:${svc.port}`,
        localUrl: `http://localhost:${svc.port}`,
        urls: hosts.map((host) => ({ host, url: `http://${host}:${svc.port}` })),
        up: health.up,
        status: health.status,
        latencyMs: health.latencyMs,
      };
    })
  );

  return NextResponse.json(
    {
      host: primaryHost,
      publicIp: publicIp || null,
      requestHost: requestHost || null,
      lanIps,
      hosts: hosts.length ? hosts : ['localhost'],
      behindProxy: Boolean(headerIp),
      services,
      generatedAt: new Date().toISOString(),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
