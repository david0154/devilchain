/** Base URLs for the companion services (all plain REST/JSON). */
export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8545';
export const BRIDGE = process.env.NEXT_PUBLIC_BRIDGE_URL || 'http://localhost:8549';
export const AI = process.env.NEXT_PUBLIC_AI_URL || 'http://localhost:8547';
export const SCAN = process.env.NEXT_PUBLIC_SCAN_URL || 'http://localhost:3000';

function portFromUrl(url: string): number {
  try {
    const port = new URL(url).port;
    if (port) return Number(port);
  } catch {
    /* ignore malformed URLs */
  }
  return 0;
}

/**
 * Resolve a service URL at request time.
 *
 * A deployment on a VPS is opened as http://<server-ip>:3003 while the bundled
 * config still says localhost. Instead of shipping a rebuild per server, keep
 * the port and swap in the host the browser actually used — the server IP is
 * detected automatically, exactly like the "Server & ports" page.
 */
export function resolveServiceUrl(configured: string, port = portFromUrl(configured)): string {
  const url = (configured || '').trim() || (port ? `http://localhost:${port}` : '');
  if (!url || typeof window === 'undefined') return url;
  try {
    const parsed = new URL(url);
    const loopback =
      parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '0.0.0.0';
    const pageHost = window.location.hostname;
    const pageIsLoopback = pageHost === 'localhost' || pageHost === '127.0.0.1' || pageHost === '::1';
    if (loopback && !pageIsLoopback) {
      return `${parsed.protocol}//${pageHost}:${port || parsed.port}`;
    }
    return url.replace(/\/$/, '');
  } catch {
    return url;
  }
}

/** Auto-detected base URL of the node REST API (port 8545 by default). */
export function apiBase(): string { return resolveServiceUrl(API, 8545); }
/** Auto-detected base URL of DevilGuard AI (port 8547 by default). */
export function aiBase(): string { return resolveServiceUrl(AI, 8547); }
/** Auto-detected base URL of DevilBridge (port 8549 by default). */
export function bridgeBase(): string { return resolveServiceUrl(BRIDGE, 8549); }
/** Auto-detected base URL of DevilScan (port 3000 by default). */
export function scanBase(): string { return resolveServiceUrl(SCAN, 3000); }

export async function svcGet<T = any>(base: string, path: string): Promise<T> {
  const res = await fetch(`${resolveServiceUrl(base)}${path}`, { cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.detail || `HTTP ${res.status}`);
  return body as T;
}

export async function svcPost<T = any>(base: string, path: string, payload: any): Promise<T> {
  const res = await fetch(`${resolveServiceUrl(base)}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.detail || `HTTP ${res.status}`);
  return body as T;
}
