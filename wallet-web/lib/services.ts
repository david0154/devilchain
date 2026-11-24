/** Base URLs for the companion services (all plain REST/JSON). */
export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8545';
export const BRIDGE = process.env.NEXT_PUBLIC_BRIDGE_URL || 'http://localhost:8549';
export const AI = process.env.NEXT_PUBLIC_AI_URL || 'http://localhost:8547';
export const SCAN = process.env.NEXT_PUBLIC_SCAN_URL || 'http://localhost:3000';

export async function svcGet<T = any>(base: string, path: string): Promise<T> {
  const res = await fetch(`${base}${path}`, { cache: 'no-store' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.detail || `HTTP ${res.status}`);
  return body as T;
}

export async function svcPost<T = any>(base: string, path: string, payload: any): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any)?.detail || `HTTP ${res.status}`);
  return body as T;
}
