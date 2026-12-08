import { NextResponse } from 'next/server';
import { legalAcceptanceRequestSchema } from '@salesmora/contracts';
import { recordLegalAcceptance } from '@salesmora/data/legal-gate';
import { getSession } from '../../../../server/auth/session';
import { database } from '../../../../server/workspaces/store';

const reply = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function POST(request: Request) {
  if (!process.env.BETTER_AUTH_URL || request.headers.get('origin') !== new URL(process.env.BETTER_AUTH_URL).origin)
    return reply({ error: 'Invalid origin.' }, 403);
  const session = await getSession({ allowPendingLegal: true });
  if (!session) return reply({ error: 'Sign in to continue.' }, 401);
  const text = await request.text();
  if (text.length > 2000) return reply({ error: 'Request too large.' }, 413);
  let value: unknown;
  try { value = JSON.parse(text); } catch { return reply({ error: 'Invalid request.' }, 400); }
  const parsed = legalAcceptanceRequestSchema.safeParse(value);
  if (!parsed.success) return reply({ error: 'Review and agree to the documents.' }, 400);
  try {
    const { termsDocumentId, privacyDocumentId } = parsed.data;
    const recorded = await recordLegalAcceptance(database(), session.user.id, termsDocumentId, privacyDocumentId);
    return recorded ? reply({ ok: true }, 200) : reply({ error: 'Documents or account have changed.' }, 409);
  } catch (error) {
    console.error(JSON.stringify({ event: 'web.legal_acceptance_failed', error: error instanceof Error ? error.name : 'UnknownError' }));
    return reply({ error: 'Your agreement could not be saved.' }, 503);
  }
}
