import { adminLegalOperationSchema } from '@salesmora/contracts';
import { NextResponse, type NextRequest } from 'next/server';
import { getAdminAuthConfiguration } from '../../../../server/auth-config';
import { getAdminSession } from '../../../../server/get-admin-session';
import { AdminLegalPublicationError } from '../../../../server/admin-legal-publication';
import { adminLegal, legalChangesEnabled } from '../../../../server/admin-legal-runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const responseHeaders = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };

async function identity(request: NextRequest) {
  const session = await getAdminSession(request.headers);
  const email = request.headers.get('x-admin-access-email');
  if (!session || !email || session.user.email.toLowerCase() !== email.toLowerCase()) {
    throw new AdminLegalPublicationError('Sign in with your verified staff identity.', 401);
  }
  return { userId: session.user.id, sessionId: session.session.id, accessEmail: email };
}

async function operation(request: NextRequest) {
  if (request.headers.get('origin') !== getAdminAuthConfiguration().trustedOrigin) {
    throw new AdminLegalPublicationError('Invalid request origin.', 403);
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    throw new AdminLegalPublicationError('Use a JSON request.', 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new AdminLegalPublicationError('Missing request body.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 16_384) {
      await reader.cancel();
      throw new AdminLegalPublicationError('The legal change request is too large.', 413);
    }
    chunks.push(value);
  }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AdminLegalPublicationError('Invalid JSON request.'); }
  const parsed = adminLegalOperationSchema.safeParse(value);
  if (!parsed.success) throw new AdminLegalPublicationError('Invalid legal change operation.');
  return parsed.data;
}

function failure(error: unknown) {
  if (error instanceof AdminLegalPublicationError) {
    return NextResponse.json({ error: error.message }, { status: error.status, headers: responseHeaders });
  }
  console.error('Admin legal change request failed.');
  return NextResponse.json({ error: 'The legal change request failed. Refresh and review before trying again.' },
    { status: 503, headers: responseHeaders });
}

export async function GET(request: NextRequest) {
  try {
    if (!legalChangesEnabled()) return new NextResponse(null, { status: 404, headers: responseHeaders });
    if (request.nextUrl.searchParams.size) throw new AdminLegalPublicationError('Legal changes do not accept query parameters.');
    const actor = await identity(request);
    return NextResponse.json(await adminLegal.read(actor, { userAgent: request.headers.get('user-agent')?.slice(0, 2048) }),
      { headers: responseHeaders });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    if (!legalChangesEnabled()) return new NextResponse(null, { status: 404, headers: responseHeaders });
    const actor = await identity(request);
    const input = await operation(request);
    const context = { userAgent: request.headers.get('user-agent')?.slice(0, 2048) };
    let result: unknown;
    switch (input.operation) {
      case 'start-confirmation': result = await adminLegal.start(actor, input.input, context); break;
      case 'start-cancellation': result = await adminLegal.startCancellation(actor, input.input, context); break;
      case 'start-schedule': result = await adminLegal.startSchedule(actor, input.input, context); break;
      case 'review-correction': result = await adminLegal.reviewCorrection(actor, input.deliveryId, context); break;
      case 'start-correction': result = await adminLegal.startCorrection(actor, input.input, context); break;
      case 'factor': result = await adminLegal.verifyFactor(actor, input.token,
        input.method === 'totp' ? { method: input.method, code: input.code } : { method: input.method, response: input.response }, context); break;
      case 'commit-confirmation': result = await adminLegal.commit(actor, input.token, context); break;
      case 'commit-cancellation': result = await adminLegal.commitCancellation(actor, input.token, context); break;
      case 'commit-schedule': result = await adminLegal.commitSchedule(actor, input.token, context); break;
      case 'commit-correction': result = await adminLegal.commitCorrection(actor, input.token, context); break;
      default: throw new AdminLegalPublicationError('Invalid legal change operation.');
    }
    return NextResponse.json(result, { headers: responseHeaders });
  } catch (error) { return failure(error); }
}
