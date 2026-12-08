import 'server-only';
import { headers } from 'next/headers';
import { database } from '../workspaces/store';
import { auth } from './auth';
import { readLegalGateStatus } from '@salesmora/data/legal-gate';

export async function getAuthenticatedSession() {
  return auth.api.getSession({ headers: await headers(), query: { disableCookieCache: true, disableRefresh: true } });
}
export async function getSession(options?: { allowPendingLegal?: boolean }) {
  const session = await getAuthenticatedSession();
  if (!session || !await database()('users').where({ id: session.user.id }).whereNull('deletionRequestedAt').whereNull('suspendedAt').first('id')) return null;
  if (!options?.allowPendingLegal) {
    const legal = await readLegalGateStatus(database(), session.user.id);
    if (legal.enabled && !legal.accepted) return null;
  }
  return session;
}

export async function getLegalCompliantAuthenticatedSession() {
  const session = await getAuthenticatedSession();
  if (!session) return null;
  const legal = await readLegalGateStatus(database(), session.user.id);
  return legal.enabled && !legal.accepted ? null : session;
}
