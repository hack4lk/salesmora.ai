import { NextResponse } from 'next/server';
import { readLegalGateStatus } from '@salesmora/data/legal-gate';
import { getSession } from '../../../../server/auth/session';
import { database } from '../../../../server/workspaces/store';

export async function GET() {
  const session = await getSession({ allowPendingLegal: true });
  if (!session) return NextResponse.json({ error: 'Sign in to continue.' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } });
  const legal = await readLegalGateStatus(database(), session.user.id);
  return NextResponse.json({ required: legal.enabled && !legal.accepted }, { headers: { 'Cache-Control': 'private, no-store' } });
}
