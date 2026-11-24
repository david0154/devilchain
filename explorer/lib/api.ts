import axios from 'axios';

export const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8545';

/** DevilChain REST responses are { ok, data, error } — unwrap them. */
export async function apiGet<T = any>(path: string): Promise<T> {
  const res = await axios.get(`${API}${path}`, { timeout: 8000 });
  const body = res.data;
  if (body && typeof body === 'object' && 'ok' in body) {
    if (!body.ok) throw new Error(body.error || 'API error');
    return body.data as T;
  }
  return body as T;
}

/** µDVC → DVC for display (amounts on-chain are integers). */
export function dvc(micro?: number): string {
  if (micro === undefined || micro === null) return '0';
  return (Number(micro) / 1_000_000).toLocaleString(undefined, {
    maximumFractionDigits: 6,
  });
}
