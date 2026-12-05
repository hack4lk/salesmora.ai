import { randomUUID } from 'node:crypto';
import type { CustomerMarketingTrigger } from '@salesmora/contracts';
import type { Knex } from 'knex';
import { workspaceEntitlements } from '../billing/entitlements';
import { currentCustomerMarketingConsent } from '../customers/marketing-consent';
import { constantContactConfig, ConstantContactProviderError, enrollNewConstantContact, type ConstantContactConfig } from './constant-contact';
import { constantContactAccessToken, constantContactConnections, type ConstantContactConnection } from './constant-contact-connection';

export const constantContactEnrollments = 'constantContactEnrollments';
const eventKey = ['workspaceId', 'listId', 'trigger', 'sourceId'];

type Enrollment = {
  id: string; workspaceId: string; customerId: string; consentId: string;
  connectionRevision: string; listId: string; trigger: CustomerMarketingTrigger; attempts: number;
  status: 'queued' | 'complete' | 'skipped' | 'cancelled' | 'failed';
};

export function constantContactEnrollmentConfig(env: NodeJS.ProcessEnv) {
  return env.CONSTANT_CONTACT_ENROLLMENT_ENABLED === 'true' ? constantContactConfig(env) : null;
}

export async function queueConstantContactEnrollment(trx: Knex.Transaction, workspaceId: string, customerId: string,
  trigger: CustomerMarketingTrigger, sourceId: string) {
  if (!constantContactEnrollmentConfig(process.env)) return;
  const connection = await trx<ConstantContactConnection>(constantContactConnections).where({ workspaceId, enabled: true, trigger })
    .first('revision', 'listId');
  if (!connection?.listId || (await workspaceEntitlements(trx, workspaceId)).plan.id === 'free') return;
  const consent = await currentCustomerMarketingConsent(trx, workspaceId, customerId);
  if (!consent) return;
  await trx(constantContactEnrollments).insert({
    id: randomUUID(), workspaceId, customerId, trigger, sourceId, consentId: consent.consentId,
    listId: connection.listId, connectionRevision: connection.revision,
  }).onConflict(eventKey).ignore();
}

function ready(db: Knex) {
  return db<Enrollment>(constantContactEnrollments).where({ status: 'queued' }).where('availableAt', '<=', db.fn.now());
}

async function withEligibleEnrollment<T>(db: Knex, candidate: Pick<Enrollment, 'id' | 'workspaceId'>,
  run: (trx: Knex.Transaction, row: Enrollment, connection: ConstantContactConnection,
    consent: NonNullable<Awaited<ReturnType<typeof currentCustomerMarketingConsent>>>) => Promise<T>) {
  return db.transaction(async trx => {
    const { id, workspaceId } = candidate;
    const workspace = await trx('workspaces').where({ id: workspaceId }).whereNull('deletionRequestedAt')
      .whereNull('suspendedAt').forUpdate().first('id');
    const row = await ready(trx).where({ id, workspaceId }).forUpdate().first();
    if (!row) return;
    const connection = workspace && await trx<ConstantContactConnection>(constantContactConnections).where({
      workspaceId, enabled: true, revision: row.connectionRevision, listId: row.listId, trigger: row.trigger,
    }).first();
    const consent = connection && (await workspaceEntitlements(trx, workspaceId)).plan.id !== 'free'
      ? await currentCustomerMarketingConsent(trx, workspaceId, row.customerId) : undefined;
    if (!connection || consent?.consentId !== row.consentId) {
      await trx(constantContactEnrollments).where({ id, workspaceId }).update({ status: 'cancelled' });
      return;
    }
    return run(trx, row, connection, consent);
  });
}

async function recordFailure(trx: Knex.Transaction, row: Enrollment, error: unknown) {
  const attempts = row.attempts + 1;
  const status = error instanceof ConstantContactProviderError ? error.status : undefined;
  const retry = attempts < 5 && (status === undefined || status === 429 || status >= 500);
  await trx(constantContactEnrollments).where({ id: row.id, workspaceId: row.workspaceId }).update(retry
    ? { attempts, availableAt: new Date(Date.now() + 30_000 * 2 ** (attempts - 1)) }
    : { attempts, status: 'failed' });
}

export async function processConstantContactEnrollment(db: Knex, config: ConstantContactConfig, send = enrollNewConstantContact) {
  const candidate = await ready(db).orderBy(['availableAt', 'id']).first('id', 'workspaceId');
  if (!candidate) return;
  // Commit rotating refresh tokens before attempting delivery.
  const access = await withEligibleEnrollment(db, candidate, async (trx, row, connection) => {
    try { return await constantContactAccessToken(trx, config, connection); }
    catch (error) { await recordFailure(trx, row, error); }
  });
  if (!access) return;

  // Serialize with customer and workspace changes while making the create-only call.
  await withEligibleEnrollment(db, candidate, async (trx, row, _connection, consent) => {
    let result;
    try { result = await send(access.token, row.listId, { email: consent.email, name: consent.name }); }
    catch (error) { await recordFailure(trx, row, error); return; }
    await trx(constantContactEnrollments).where({ id: row.id, workspaceId: row.workspaceId }).update({
      attempts: row.attempts + 1, status: result === 'created' ? 'complete' : 'skipped',
    });
  });
}
