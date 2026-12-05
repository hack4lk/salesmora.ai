import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { googleCalendarConfig, openGoogleCalendarAttempt } from '@salesmora/data/integrations/google-calendar';
import { getSession } from '../../../../../../server/auth/session';
import { completeGoogleCalendarConnection, googleCalendarCookie, googleCalendarCookieOptions } from '../../../../../../server/integrations/google-calendar';

export async function GET(request: Request) {
  const config = googleCalendarConfig(process.env);
  if (!config) return new Response(null, { status: 404 });
  const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
  const params = new URL(request.url).searchParams;
  const session = await getSession();
  const target = new URL(session ? '/integrations' : '/login', config.origin);
  const name = googleCalendarCookie(config);
  const envelope = (await cookies()).get(name)?.value;
  if (session && envelope && request.url.length <= 16000 && params.getAll('state').length === 1) {
    const attempt = openGoogleCalendarAttempt(config, envelope, session.session.id, params.get('state')!);
    if (attempt) {
      target.search = new URLSearchParams({ workspace: attempt.workspaceId, integration: 'google-calendar' }).toString();
      let status = 'failed';
      try {
        const code = params.get('code');
        if (params.getAll('code').length === 1 && code && !params.has('error')) {
          await completeGoogleCalendarConnection(session.user.id, attempt, code, config);
          status = 'connected';
        } else if (params.get('error') === 'access_denied') status = 'cancelled';
      } catch { /* Avoid returning or logging OAuth provider errors and credentials. */ }
      target.searchParams.set('google', status);
      const response = NextResponse.redirect(target, { status: 303, headers });
      response.cookies.set(name, '', { ...googleCalendarCookieOptions(config), maxAge: 0 });
      return response;
    }
  }
  if (session) target.search = 'integration=google-calendar&google=failed';
  return NextResponse.redirect(target, { status: 303, headers });
}
