import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { openSlackAttempt, slackConfig } from '@salesmora/data/integrations/slack';
import { getSession } from '../../../../../../server/auth/session';
import { completeSlackConnection, slackCookie, slackCookieOptions } from '../../../../../../server/integrations/slack';

export async function GET(request: Request) {
  const config = slackConfig(process.env);
  if (!config) return new Response(null, { status: 404 });
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const params = new URL(request.url).searchParams;
  const session = await getSession();
  const target = new URL(session ? '/integrations?integration=slack&slack=failed' : '/login', config.origin);
  const envelope = (await cookies()).get(slackCookie)?.value;
  const state = params.get('state');
  if (session && envelope && state && request.url.length <= 16000 && params.getAll('state').length === 1) {
    const attempt = openSlackAttempt(config, envelope, session.session.id, state);
    if (attempt) {
      target.searchParams.set('workspace', attempt.workspaceId);
      try {
        const code = params.get('code');
        if (code && params.getAll('code').length === 1 && !params.has('error')) {
          await completeSlackConnection(session.user.id, attempt, code, config);
          target.searchParams.set('slack', 'connected');
        } else if (params.get('error') === 'access_denied') target.searchParams.set('slack', 'cancelled');
      } catch { /* Authorization codes and provider details must stay out of responses and logs. */ }
      const response = NextResponse.redirect(target, { status: 303, headers });
      response.cookies.set(slackCookie, '', { ...slackCookieOptions, maxAge: 0 });
      return response;
    }
  }
  return NextResponse.redirect(target, { status: 303, headers });
}
