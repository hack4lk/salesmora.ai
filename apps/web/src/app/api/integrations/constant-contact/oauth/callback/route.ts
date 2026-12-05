import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { constantContactConfig, openConstantContactAttempt } from '@salesmora/data/integrations/constant-contact';
import { getSession } from '../../../../../../server/auth/session';
import { completeConstantContactConnection, constantContactCookie, constantContactCookieOptions } from '../../../../../../server/integrations/constant-contact';

export async function GET(request: Request) {
  const config = constantContactConfig(process.env);
  if (!config) return new Response(null, { status: 404 });
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const session = await getSession();
  const target = new URL(session ? '/integrations?integration=constant-contact&constantContact=failed' : '/login', config.origin);
  if (!session || request.url.length > 16_000) return NextResponse.redirect(target, { status: 303, headers });
  const params = new URL(request.url).searchParams;
  const cookieName = constantContactCookie(config);
  const envelope = (await cookies()).get(cookieName)?.value;
  const state = params.get('state');
  const attempt = envelope && state && params.getAll('state').length === 1
    ? openConstantContactAttempt(config, envelope, session.session.id, state) : undefined;
  if (!attempt) return NextResponse.redirect(target, { status: 303, headers });
  target.searchParams.set('workspace', attempt.workspaceId);
  try {
    const code = params.get('code');
    if (code && params.getAll('code').length === 1 && !params.has('error')) {
      await completeConstantContactConnection(session.user.id, attempt, code, config);
      target.searchParams.set('constantContact', 'connected');
    } else if (params.get('error') === 'access_denied') target.searchParams.set('constantContact', 'cancelled');
  } catch { /* Preserve the saved connection and avoid returning private provider errors. */ }
  const response = NextResponse.redirect(target, { status: 303, headers });
  response.cookies.set(cookieName, '', { ...constantContactCookieOptions(config), maxAge: 0 });
  return response;
}
