import { NextResponse } from 'next/server';
import { currentSession } from '@/lib/auth';

/**
 * DevilSocial API — posts and likes persisted by DevilStorage records.
 * Posting requires a wallet session (see /api/auth/callback).
 */
const STORAGE = process.env.STORAGE_URL || 'http://devilstorage:8548';
export const dynamic = 'force-dynamic';

type Rec = { id: string; owner: string; created_at: number; data: any };

async function listRecords(collection: string, limit = 200): Promise<Rec[]> {
  const res = await fetch(`${STORAGE}/records/${collection}?limit=${limit}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`storage ${res.status}`);
  const body = await res.json();
  return (body.records ?? []) as Rec[];
}

async function addRecord(collection: string, owner: string, data: any) {
  const res = await fetch(`${STORAGE}/records`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ collection, owner, data }),
  });
  return res.json();
}

export async function GET() {
  try {
    const records = await listRecords('social');
    const likes = records.filter((r) => r.data?.type === 'like');

    const counts: Record<string, number> = {};
    for (const like of likes) {
      const pid = like.data?.post_id;
      if (pid) counts[pid] = (counts[pid] ?? 0) + 1;
    }

    const posts = records
      .filter((r) => r.data?.type === 'post')
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, 100)
      .map((r) => ({
        id: r.id,
        author: r.owner,
        content: String(r.data?.content ?? ''),
        timestamp: r.created_at * 1000,
        likes: counts[r.id] ?? 0,
      }));

    return NextResponse.json({ posts });
  } catch (e: any) {
    return NextResponse.json({ posts: [], error: `DevilStorage unreachable: ${e.message}` }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const session = currentSession();
  if (!session) {
    return NextResponse.json({ error: 'Sign in with DevilWallet to post' }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid JSON' }, { status: 400 });
  }

  const content = String(body?.content ?? '').trim();
  if (!content) return NextResponse.json({ error: 'content required' }, { status: 400 });
  if (content.length > 1000) return NextResponse.json({ error: 'post too long (max 1000)' }, { status: 400 });

  const result = await addRecord('social', session.address, { type: 'post', content });
  if (!result?.success) {
    return NextResponse.json({ error: result?.error ?? 'storage rejected the post' }, { status: 502 });
  }
  return NextResponse.json({ ok: true, id: result.id, author: session.address });
}
