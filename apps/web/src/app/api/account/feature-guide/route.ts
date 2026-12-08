import { NextResponse } from 'next/server';
import { getSession } from '../../../../server/auth/session';
import { database } from '../../../../server/workspaces/store';

const headers = { 'Cache-Control': 'private, no-store' };
const signIn = () => NextResponse.json({ error: 'Sign in to continue.' }, { status: 401, headers });
const unavailable = () => NextResponse.json({ error: 'The guide preference is temporarily unavailable.' }, { status: 503, headers });

function activeAccount(id: string) {
  return database()('users').where({ id, onboardingStatus: 'complete' })
    .whereNull('suspendedAt').whereNull('deletionRequestedAt');
}

export async function GET() {
  const session = await getSession();
  if (!session) return signIn();
  try {
    const account = await activeAccount(session.user.id).first('featureGuideSeen');
    if (!account) return signIn();
    return NextResponse.json({ viewerId: session.user.id, seen: account.featureGuideSeen }, { headers });
  } catch {
    return unavailable();
  }
}

export async function PUT(request: Request) {
  const origin = process.env.BETTER_AUTH_URL;
  if (!origin || request.headers.get('origin') !== new URL(origin).origin) {
    return NextResponse.json({ error: 'Invalid origin.' }, { status: 403, headers });
  }
  const session = await getSession();
  if (!session) return signIn();
  const text = await request.text();
  if (text.length > 512) return NextResponse.json({ error: 'Request too large.' }, { status: 413, headers });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: 'Invalid guide preference.' }, { status: 400, headers });
  }
  if (!body || typeof body !== 'object' || !('viewerId' in body) || body.viewerId !== session.user.id) {
    return NextResponse.json({ error: 'Account changed. Sign in to continue.' }, { status: 403, headers });
  }
  try {
    await activeAccount(session.user.id).where('featureGuideSeen', false).update({ featureGuideSeen: true });
    return new NextResponse(null, { status: 204, headers });
  } catch {
    return unavailable();
  }
}
