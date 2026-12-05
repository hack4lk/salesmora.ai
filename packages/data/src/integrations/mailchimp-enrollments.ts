import { randomUUID } from 'node:crypto';
import type { CustomerMarketingTrigger } from '@salesmora/contracts';
import type { Knex } from 'knex';
import { workspaceEntitlements } from '../billing/entitlements';
import { currentCustomerMarketingConsent } from '../customers/marketing-consent';
import { enrollNewMailchimpContact, mailchimpConfig, MailchimpProviderError, openMailchimpCredential, type MailchimpConfig } from './mailchimp';

const connections = 'workspaceMailchimpConnections';
export const mailchimpEnrollments = 'mailchimpEnrollments';
const eventKey = ['workspaceId', 'audienceId', 'trigger', 'sourceId'];
const maxAttempts = 5;
type Connection = { workspaceId: string; revision: string; audienceId: string; enabled: boolean; trigger: CustomerMarketingTrigger; credential: string };
type Enrollment = {
  id: string; workspaceId: string; customerId: string; consentId: string; connectionRevision: string;
  audienceId: string; trigger: CustomerMarketingTrigger; sourceId: string; attempts: number;
  status: 'queued' | 'complete' | 'cancelled' | 'failed';
};

export function mailchimpEnrollmentConfig(env: NodeJS.ProcessEnv) {
  return env.MAILCHIMP_ENROLLMENT_ENABLED === 'true' ? mailchimpConfig(env) : null;
}

export async function queueMailchimpEnrollment(trx: Knex.Transaction, workspaceId: string, customerId: string,
  trigger: CustomerMarketingTrigger, sourceId: string) {
  if (!mailchimpEnrollmentConfig(process.env)) return;
  const connection = await trx<Connection>(connections).where({ workspaceId, enabled: true, trigger }).first('revision', 'audienceId');
  if (!connection || (await workspaceEntitlements(trx, workspaceId)).plan.id === 'free') return;
  const consent = await currentCustomerMarketingConsent(trx, workspaceId, customerId);
  if (!consent) return;
  await trx(mailchimpEnrollments).insert({
    id: randomUUID(), workspaceId, customerId, trigger, sourceId, consentId: consent.consentId,
    audienceId: connection.audienceId, connectionRevision: connection.revision,
  }).onConflict(eventKey).ignore();
}

function retryTime(error: unknown, attempts: number) {
  const status = error instanceof MailchimpProviderError ? error.status : undefined;
  if (attempts >= maxAttempts || (status !== undefined && status !== 429 && status < 500)) return undefined;
  const hint = error instanceof MailchimpProviderError ? error.retryAfter : null;
  const now = Date.now();
  const providerTime = hint && /^\d+$/.test(hint) ? now + Number(hint) * 1000 : Date.parse(hint ?? '');
  const next = Math.max(now + 30_000 * 2 ** (attempts - 1), Number.isFinite(providerTime) ? providerTime : 0);
  if (next <= now + 30 * 86_400_000) return new Date(next);
}

export async function processMailchimpEnrollment(db: Knex, config: MailchimpConfig, send = enrollNewMailchimpContact) {
  const ready = (trx: Knex) => trx<Enrollment>(mailchimpEnrollments).where({ status: 'queued' }).where('availableAt', '<=', trx.fn.now());
  const candidate = await ready(db).orderBy(['availableAt', 'id']).first('id', 'workspaceId');
  if (!candidate) return;
  await db.transaction(async trx => {
    const { workspaceId } = candidate;
    // Match the workspace lock used by customer, plan and integration mutations.
    const workspace = await trx('workspaces').where({ id: workspaceId }).whereNull('deletionRequestedAt')
      .whereNull('suspendedAt').forUpdate().first('id');
    const row = await ready(trx).where({ id: candidate.id, workspaceId }).forUpdate().first();
    if (!row) return;
    const target = trx(mailchimpEnrollments).where({ id: row.id, workspaceId });
    const connection = workspace && await trx<Connection>(connections).where({
      workspaceId, enabled: true, revision: row.connectionRevision, audienceId: row.audienceId, trigger: row.trigger,
    }).first();
    const consent = connection && (await workspaceEntitlements(trx, workspaceId)).plan.id !== 'free'
      ? await currentCustomerMarketingConsent(trx, workspaceId, row.customerId) : undefined;
    if (!connection || consent?.consentId !== row.consentId) {
      await target.update({ status: 'cancelled' });
      return;
    }
    let credential;
    try { credential = openMailchimpCredential(config, workspaceId, connection.credential); }
    catch { await target.update({ status: 'failed' }); return; }
    const attempts = row.attempts + 1;
    try { await send(credential, row.audienceId, { email: consent.email, name: consent.name }); }
    catch (error) {
      const availableAt = retryTime(error, attempts);
      await target.update(availableAt ? { attempts, availableAt } : { attempts, status: 'failed' });
      return;
    }
    await target.update({ attempts, status: 'complete' });
  });
}
