import { NextResponse } from 'next/server';
import { currentSession } from '@/lib/auth';

/**
 * DevilChat API — messages are now indexed in DevilChain chain state through
 * the node's chat API (`/api/chat/*`), not a separate storage record.
 *
 * The sender is always the wallet session; the node is called with the shared
 * CHAT_RELAY_KEY so authorship cannot be spoofed by the browser.
 */
const NODE = process.env.NODE_API || 'http://devilchain-node:8545';
const RELAY_KEY = process.env.CHAT_RELAY_KEY || '';
export const dynamic = 'force-dynamic';

/** Deterministic DM room id: dm:<lower-address>:<higher-address> */
function dmRoom(a: string, b: string): string {
  const [x, y] = [a, b].sort();
  return `dm:${x}:${y}`;
}

export async function GET(req: Request) {
  const session = currentSession();
  if (!session) return NextResponse.json({ messages: [], error: 'not signed in' }, { status: 401 });

  const b = new URL(req.url).searchParams.get('b') ?? '';
  if (!b) return NextResponse.json({ messages: [] });

  try {
    const room = dmRoom(session.address, b);
    const res = await fetch(
      `${NODE}/api/chat/messages?room=${encodeURIComponent(room)}&limit=300`,
      { cache: 'no-store' },
    );
    const body = await res.json();
    if (!res.ok || body?.ok === false) throw new Error(body?.error || `node ${res.status}`);
    const rows = body?.data?.messages ?? body?.messages ?? [];

    const messages = rows
      .filter((m: any) => m.from === session.address || m.from === b)
      .map((m: any) => ({
        id: m.id,
        from: m.from,
        to: m.to ?? '',
        text: String(m.text ?? ''),
        timestamp: Number(m.timestamp ?? 0) * 1000,
      }));

    return NextResponse.json({ messages, room, source: 'devilchain' });
  } catch (e: any) {
    return NextResponse.json({ messages: [], error: `DevilChain node unreachable: ${e.message}` }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const session = currentSession();
  if (!session) return NextResponse.json({ error: 'Sign in with DevilWallet to chat' }, { status: 401 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid JSON' }, { status: 400 });
  }

  const to = String(body?.to ?? '').trim();
  const text = String(body?.text ?? '').trim();

  if (!/^db1x[0-9a-f]{32}$/.test(to)) return NextResponse.json({ error: 'invalid peer address' }, { status: 400 });
  if (!text) return NextResponse.json({ error: 'text required' }, { status: 400 });
  if (text.length > 2000) return NextResponse.json({ error: 'message too long (max 2000)' }, { status: 400 });

  if (!RELAY_KEY) {
    return NextResponse.json({ error: 'chat relay not configured (CHAT_RELAY_KEY)' }, { status: 503 });
  }

  const room = dmRoom(session.address, to);
  try {
    const res = await fetch(`${NODE}/api/chat/relay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-chat-key': RELAY_KEY },
      body: JSON.stringify({ room, from: session.address, to, text }),
    });
    const out = await res.json();
    if (!res.ok || out?.ok === false) throw new Error(out?.error || `node ${res.status}`);
    const m = out?.data?.message;
    return NextResponse.json({
      message: {
        id: m?.id,
        from: m?.from ?? session.address,
        to: m?.to ?? to,
        text: m?.text ?? text,
        timestamp: Number(m?.timestamp ?? Math.floor(Date.now() / 1000)) * 1000,
      },
      room,
      source: 'devilchain',
    });
  } catch (e: any) {
    return NextResponse.json({ error: `Could not record on DevilChain: ${e.message}` }, { status: 503 });
  }
}
