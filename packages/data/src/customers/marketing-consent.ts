import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import type { WorkspaceIdentity } from '../authorization/store';
import { customerMarketingNoticeVersion } from '@salesmora/contracts';

const table = 'customerEmailMarketingConsents';
type ConsentSource = 'customer-create' | 'customer-profile';
export const normalizeMarketingEmail = (email: string) => email.trim().toLowerCase();

function activeFor(trx: Knex.Transaction, workspaceId: string, customerId: string, email: string) {
  return trx(table).where({ workspaceId, customerId, email: normalizeMarketingEmail(email) }).whereNull('revokedAt');
}

export async function hasCustomerMarketingConsent(trx: Knex.Transaction, workspaceId: string, customerId: string, email: string) {
  return Boolean(await activeCustomerMarketingConsent(trx, workspaceId, customerId, email));
}

export async function activeCustomerMarketingConsent(trx: Knex.Transaction, workspaceId: string, customerId: string, email: string) {
  if (email) return activeFor(trx, workspaceId, customerId, email).first<{ id: string }>('id');
  return undefined;
}

export async function recordCustomerMarketingConsent(trx: Knex.Transaction, identity: WorkspaceIdentity, customerId: string, email: string, source: ConsentSource) {
  if (await hasCustomerMarketingConsent(trx, identity.workspaceId, customerId, email)) return;
  await trx(table).insert({
    id: randomUUID(), workspaceId: identity.workspaceId, customerId, email: normalizeMarketingEmail(email),
    source, recordedBy: identity.userId, noticeVersion: customerMarketingNoticeVersion,
  });
}

export async function revokeCustomerMarketingConsent(trx: Knex.Transaction, identity: WorkspaceIdentity, customerId: string, email: string) {
  if (!email) return;
  await activeFor(trx, identity.workspaceId, customerId, email)
    .update({ revokedAt: trx.fn.now(), revokedBy: identity.userId });
}

export async function currentCustomerMarketingConsent(trx: Knex.Transaction, workspaceId: string, customerId: string) {
  const customer = await trx('customers').where({ workspaceId, id: customerId }).whereNull('archivedAt')
    .first<{ email: string; name: string }>('email', 'name');
  if (!customer?.email) return undefined;
  const email = normalizeMarketingEmail(customer.email);
  const consent = await activeCustomerMarketingConsent(trx, workspaceId, customerId, email);
  if (consent) return { email, name: customer.name, consentId: consent.id };
}
