import { NextResponse } from 'next/server';
import { currentSession } from '@/lib/auth';

const STORAGE = process.env.STORAGE_URL || 'http://devilstorage:8548';
export const dynamic = 'force-dynamic';

/** Likes are append-only records; one per (post, address) from the session. */
export async function POST(req: Request) {
  const session = currentSession();
  if (!session) return NextResponse.json({ error: 'Sign in to like posts' }, { status: 401 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid JSON' }, { status: 400 });
  }

  const postId = String(body?.post_id ?? '').trim();
  if (!postId) return NextResponse.json({ error: 'post_id required' }, { status: 400 });

  const listRes = await fetch(`${STORAGE}/records/social?limit=200`, { cache: 'no-store' });
  const list = await listRes.json();
  const already = (list.records ?? []).some(
    (r: any) => r.data?.type === 'like' && r.data?.post_id === postId && r.owner === session.address,
  );
  if (already) return NextResponse.json({ ok: true, deduped: true });

  const res = await fetch(`${STORAGE}/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      collection: 'social',
      owner: session.address,
      data: { type: 'like', post_id: postId },
    }),
  });
  const result = await res.json();
  if (!result?.success) return NextResponse.json({ error: result?.error ?? 'like failed' }, { status: 502 });
  return NextResponse.json({ ok: true, id: result.id });
}
