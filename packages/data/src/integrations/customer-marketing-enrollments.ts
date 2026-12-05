import type { CustomerMarketingTrigger } from '@salesmora/contracts';
import type { Knex } from 'knex';
import { constantContactEnrollmentConfig, queueConstantContactEnrollment } from './constant-contact-enrollments';
import { mailchimpEnrollmentConfig, queueMailchimpEnrollment } from './mailchimp-enrollments';

export async function queueCustomerMarketingEnrollment(trx: Knex.Transaction, workspaceId: string, customerId: string,
  trigger: CustomerMarketingTrigger, sourceId: string) {
  await queueMailchimpEnrollment(trx, workspaceId, customerId, trigger, sourceId);
  await queueConstantContactEnrollment(trx, workspaceId, customerId, trigger, sourceId);
}

export async function queueCustomerMarketingFirstJob(trx: Knex.Transaction, workspaceId: string, customerId: string, jobId: string) {
  // Record first Jobs even when both integrations are disabled or the Job is later removed.
  const inserted = await trx('customerJobHistory').insert({ workspaceId, customerId })
    .onConflict(['workspaceId', 'customerId']).ignore().returning('customerId');
  if (!inserted.length || (!mailchimpEnrollmentConfig(process.env) && !constantContactEnrollmentConfig(process.env))) return;
  const previous = await trx('jobs').where({ workspaceId, customerId }).whereNot({ id: jobId }).first('id');
  if (!previous) await queueCustomerMarketingEnrollment(trx, workspaceId, customerId, 'first-job-created', jobId);
}
