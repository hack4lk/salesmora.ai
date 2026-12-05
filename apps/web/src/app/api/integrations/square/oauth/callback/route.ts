import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { squareConfig, openSquareAttempt } from '@salesmora/data/integrations/square';
import { getSession } from '../../../../../../server/auth/session';
import { completeSquareConnection, squareCookie, squareCookieOptions } from '../../../../../../server/integrations/square';

export async function GET(request: Request) {
  const config = squareConfig(process.env);
  if (!config) return new Response(null, { status: 404 });
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const session = await getSession();
  const target = new URL(session ? '/integrations?integration=square&square=failed' : '/login', config.origin);
  if (!session || request.url.length > 16_000) return NextResponse.redirect(target, { status: 303, headers });
  const params = new URL(request.url).searchParams;
  const cookieName = squareCookie(config);
  const envelope = (await cookies()).get(cookieName)?.value;
  const state = params.get('state');
  const attempt = envelope && state && params.getAll('state').length === 1
    ? openSquareAttempt(config, envelope, session.session.id, state) : undefined;
  if (!attempt) return NextResponse.redirect(target, { status: 303, headers });
  target.searchParams.set('workspace', attempt.workspaceId);
  try {
    const code = params.get('code');
    if (code && params.getAll('code').length === 1 && !params.has('error')) {
      await completeSquareConnection(session.user.id, attempt, code, config);
      target.searchParams.set('square', 'connected');
    } else if (params.get('error') === 'access_denied') target.searchParams.set('square', 'cancelled');
  } catch { /* Preserve the saved connection and avoid returning private provider errors. */ }
  const response = NextResponse.redirect(target, { status: 303, headers });
  response.cookies.set(cookieName, '', { ...squareCookieOptions(config), maxAge: 0 });
  return response;
}
