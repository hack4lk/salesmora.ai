import type { Knex } from 'knex';
import { workflowDefinitionSchema } from '@salesmora/contracts';
import { constantContactConnections } from '../integrations/constant-contact-connection';
import { slackConnections } from '../integrations/slack-deliveries';

export async function firstJobMayEnroll(trx: Knex.Transaction, workspaceId: string, customerId: string) {
  const customer = { workspaceId, customerId };
  if (await trx('customerJobHistory').where(customer).first('customerId') ||
      await trx('jobs').where(customer).first('id')) return false;
  const active = { workspaceId, enabled: true, trigger: 'first-job-created' };
  // A configured destination is enough to require the signed-in flow.
  return Boolean(await trx('workspaceMailchimpConnections').where(active).first('workspaceId') ||
    await trx(constantContactConnections).where(active).first('workspaceId'));
}

const customerEffects = {
  schedule: ['customer_schedule_change', 'customer_visit_reminder', 'routine_booking', 'cancellation_fill'],
  complete: ['post_job_thank_you', 'service_due', 'annual_service_review', 'customer_visit_reminder', 'customer_schedule_change'],
};

export async function mayActivateCustomerWorkflow(trx: Knex.Transaction, workspaceId: string, action: keyof typeof customerEffects) {
  const definitions: unknown[] = await trx('workflows').where({ workspaceId }).whereIn('status', ['active', 'paused'])
    .whereNull('deletedAt').pluck('definition');
  return definitions.some(raw => {
    const result = workflowDefinitionSchema.safeParse(raw);
    return !result.success || customerEffects[action].includes(result.data.kind);
  });
}

export async function mayNotifySlackOfReschedule(trx: Knex.Transaction, workspaceId: string) {
  const connection = await trx(slackConnections).where({ workspaceId, enabled: true }).first<{ alertKinds: string[] }>('alertKinds');
  return Boolean(connection && (!Array.isArray(connection.alertKinds) || connection.alertKinds.includes('visit-changed')));
}
