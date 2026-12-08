import { randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { capturePublicConfig, captureRequestSurface, capturePublicHeaders } from './server/lead-capture/public-config';
import { captureSubmissionPolicy } from './server/lead-capture/submission-policy';
import { legalGateExempt } from './server/auth/legal-gate-paths';
export async function proxy(request: NextRequest) {
  const development = process.env.NODE_ENV === 'development', config = capturePublicConfig();
  const surface = captureRequestSurface(request.headers.get('host'), request.nextUrl.pathname, request.method, config, development);
  if (surface === 'application') {
    if (legalGateExempt(request.nextUrl.pathname, request.method)) return NextResponse.next();
    try {
      const { auth } = await import('./server/auth/auth');
      const session = await auth.api.getSession({ headers: request.headers, query: { disableCookieCache: true, disableRefresh: true } });
      if (!session) return NextResponse.next();
      const [{ database }, { readLegalGateStatus }] = await Promise.all([
        import('./server/workspaces/store'), import('@salesmora/data/legal-gate'),
      ]);
      const legal = await readLegalGateStatus(database(), session.user.id);
      if (!legal.enabled || legal.accepted) return NextResponse.next();
      if (request.nextUrl.pathname.startsWith('/api/')) {
        return NextResponse.json({ error: 'Review the agreements to continue.', code: 'legal_acceptance_required' },
          { status: 428, headers: { 'Cache-Control': 'private, no-store' } });
      }
      return NextResponse.redirect(new URL('/legal-acceptance', request.url), {
        status: request.method === 'GET' || request.method === 'HEAD' ? 307 : 303,
        headers: { 'Cache-Control': 'private, no-store' },
      });
    } catch (error) {
      console.error(JSON.stringify({ event: 'web.legal_gate_failed', error: error instanceof Error ? error.name : 'UnknownError' }));
      return new NextResponse('Access is temporarily unavailable.', { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
    }
  }
  const nonce = randomBytes(18).toString('base64'), headers = capturePublicHeaders(surface === 'embed', nonce, development, !!captureSubmissionPolicy());
  if (surface === 'reject' || surface === 'unconfigured') return new NextResponse(surface === 'unconfigured' ? 'Requests are temporarily unavailable.' : 'Not found.', { status: surface === 'unconfigured' ? 503 : 404, headers });
  const forwarded = new Headers(request.headers);
  // Public rendering never consumes app sessions, including deliberately supplied domain cookies.
  forwarded.delete('cookie'); forwarded.delete('authorization'); forwarded.delete('x-forwarded-host');
  forwarded.set('Content-Security-Policy', headers['Content-Security-Policy']);
  const response = NextResponse.next({ request: { headers: forwarded } });
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}
export const config = { matcher: '/:path*' };
