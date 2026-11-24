import { NextResponse } from 'next/server';
import { currentSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = currentSession();
  if (!session) return NextResponse.json({ address: null }, { status: 401 });
  return NextResponse.json({ address: session.address, exp: session.exp });
}
