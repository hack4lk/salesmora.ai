import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { mailchimpConfig, openMailchimpAttempt } from '@salesmora/data/integrations/mailchimp';
import { getSession } from '../../../../../../server/auth/session';
import { completeMailchimpConnection, mailchimpCookie, mailchimpCookieOptions } from '../../../../../../server/integrations/mailchimp';

export async function GET(request: Request) {
  const config = mailchimpConfig(process.env);
  if (!config) return new Response(null, { status: 404 });
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const session = await getSession();
  const target = new URL(session ? '/integrations?integration=mailchimp&mailchimp=failed' : '/login', config.origin);
  if (!session || request.url.length > 16000) return NextResponse.redirect(target, { status: 303, headers });
  const params = new URL(request.url).searchParams;
  const cookieName = mailchimpCookie(config);
  const envelope = (await cookies()).get(cookieName)?.value;
  const state = params.get('state');
  const attempt = envelope && state && params.getAll('state').length === 1
    ? openMailchimpAttempt(config, envelope, session.session.id, state) : undefined;
  if (!attempt) return NextResponse.redirect(target, { status: 303, headers });
  target.searchParams.set('workspace', attempt.workspaceId);
  try {
    const code = params.get('code');
    if (code && params.getAll('code').length === 1 && !params.has('error')) {
      await completeMailchimpConnection(session.user.id, attempt, code, config);
      target.searchParams.set('mailchimp', 'connected');
    } else if (params.get('error') === 'access_denied') target.searchParams.set('mailchimp', 'cancelled');
  } catch { /* Preserve the current connection and keep provider errors out of the URL. */ }
  const response = NextResponse.redirect(target, { status: 303, headers });
  response.cookies.set(cookieName, '', { ...mailchimpCookieOptions(config), maxAge: 0 });
  return response;
}
