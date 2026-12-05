import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { customerMarketingNoticeVersion, permissionIds } from '@salesmora/contracts';
import { initializeWorkspacePolicy } from '../authorization/store';
import { migrateFreshBaseline } from '../baseline-runner';
import { createCustomer } from '../customers/store';
import { revokeCustomerMarketingConsent } from '../customers/marketing-consent';
import { createDatabase } from '../database';
import { createJob } from '../jobs/store';
import { constantContactEnrollmentConfig, constantContactEnrollments, processConstantContactEnrollment } from './constant-contact-enrollments';
import { ConstantContactProviderError, sealConstantContactCredential } from './constant-contact';
import { mailchimpEnrollmentConfig, mailchimpEnrollments, processMailchimpEnrollment } from './mailchimp-enrollments';
import { MailchimpProviderError, sealMailchimpCredential, type MailchimpCredential } from './mailchimp';

process.loadEnvFile(fileURLToPath(new URL('../../../../.env.local', import.meta.url)));
const target = new URL(process.env.TEST_DATABASE_URL ?? '');
if (!['127.0.0.1', 'localhost'].includes(target.hostname) || target.port !== '55432' || target.pathname !== '/salesmora_test') {
  throw new Error('Mailchimp rehearsal requires the local test database host.');
}
Object.assign(process.env, {
  MAILCHIMP_ENABLED: 'true', MAILCHIMP_ENROLLMENT_ENABLED: 'true', MAILCHIMP_CLIENT_ID: 'fixture-id',
  MAILCHIMP_CLIENT_SECRET: 'fixture-secret', MAILCHIMP_ENCRYPTION_KEY: Buffer.alloc(32, 8).toString('base64'),
  CONSTANT_CONTACT_ENABLED: 'true', CONSTANT_CONTACT_ENROLLMENT_ENABLED: 'true', CONSTANT_CONTACT_CLIENT_ID: 'fixture-cc-id',
  CONSTANT_CONTACT_CLIENT_SECRET: 'fixture-cc-secret', CONSTANT_CONTACT_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
  BETTER_AUTH_URL: 'https://example.test',
});
const config = mailchimpEnrollmentConfig(process.env)!;
const ccConfig = constantContactEnrollmentConfig(process.env)!;
const admin = createDatabase(target.href);
const databaseName = `mailchimp_rehearsal_${randomUUID().replaceAll('-', '')}_test`;
target.pathname = `/${databaseName}`;
const db = createDatabase(target.href);
const runtime = (role: string, password: string | undefined) => {
  if (!password) throw new Error('Missing local runtime role password');
  const url = new URL(target);
  url.username = role;
  url.password = password;
  return createDatabase(url.href);
};
const web = runtime('salesmora_web', process.env.DB_WEB_PASSWORD);
const worker = runtime('salesmora_worker', process.env.DB_WORKER_PASSWORD);
const workspaceId = randomUUID(), userId = randomUUID();
const identity = { workspaceId, userId }, enabled = [...permissionIds];
const credential = { method: 'oauth', token: 'fixture-token' } as const;
const connection = db('workspaceMailchimpConnections').where({ workspaceId });
const queue = () => db(mailchimpEnrollments).where({ workspaceId });
const ccConnection = () => db('workspaceConstantContactConnections').where({ workspaceId });
const ccQueue = () => db(constantContactEnrollments).where({ workspaceId });
const listId = randomUUID();
const ccDelivered: { email: string; name: string }[] = [];
const sendCC = async (token: string, list: string, contact: { email: string; name: string }) => {
  assert.equal(token, 'fixture-cc-access');
  assert.equal(list, listId);
  ccDelivered.push(contact);
  return 'created' as const;
};
const delivered: { email: string; name: string }[] = [];
const send = async (received: MailchimpCredential, audience: string, contact: { email: string; name: string }) => {
  assert.deepEqual(received, credential);
  assert.equal(audience, 'fixture-audience');
  delivered.push(contact);
};
async function customer(name: string, consent: boolean) {
  const email = `${name}@example.test`;
  const { customerId } = await createCustomer(web, identity, enabled, {
    workspaceId, submissionId: randomUUID(), ...(consent && { marketingConsent: customerMarketingNoticeVersion }),
    values: { name: `${name} Customer`, type: 'person', email, ownerId: '', companyName: '', phone: '', location: '', internalNotes: '' },
  });
  return { customerId, email };
}
let created = false;
try {
  await admin.raw('CREATE DATABASE ??', [databaseName]);
  created = true;
  await migrateFreshBaseline(db);
  const now = new Date();
  await db.transaction(async trx => {
    await trx('users').insert({ id: userId, name: 'Mailchimp fixture', email: 'owner@example.test', createdAt: now, updatedAt: now, termsVersion: 'fixture', termsAcceptedAt: now });
    await trx('workspaces').insert({ id: workspaceId, ownerId: userId, businessName: 'Mailchimp fixture', businessType: 'plumbing', postalCode: '', serviceRange: '',
      planOverride: 'standard', planOverrideEndsAt: new Date(Date.now() + 3600000), planOverrideReason: 'test', planOverrideId: randomUUID() });
    await trx('workspaceMemberships').insert({ workspaceId, userId, role: 'owner' });
    await initializeWorkspacePolicy(trx, identity);
  });
  await db('workspaceMailchimpConnections').insert({ workspaceId, revision: randomUUID(), credential: sealMailchimpCredential(config, workspaceId, credential),
    accountId: 'fixture-account', accountName: 'Fixture Account', enabled: true, audienceId: 'fixture-audience', audienceName: 'Fixture Audience', trigger: 'customer-created' });
  await db('workspaceConstantContactConnections').insert({
    workspaceId, revision: randomUUID(), listId, listName: 'Fixture list', trigger: 'customer-created',
    credential: sealConstantContactCredential(ccConfig, workspaceId, {
      accessToken: 'fixture-cc-access', refreshToken: 'fixture-cc-refresh', expiresAt: Date.now() + 3600_000,
    }),
  });
  await customer('before-constant-contact-enable', true);
  assert.equal((await ccQueue()).length, 0);
  await queue().delete();
  await ccConnection().update({ enabled: true });
  const first = await customer('first', true);
  await customer('without-consent', false);
  assert.equal((await queue()).length, 1);
  await processMailchimpEnrollment(worker, config, async () => { throw new MailchimpProviderError(429, '60'); });
  assert.equal((await queue().first()).attempts, 1);
  assert.equal((await queue().first()).status, 'queued');
  await queue().update({ availableAt: new Date(0) });
  await processMailchimpEnrollment(worker, config, send);
  assert.equal((await ccQueue()).length, 1);
  await processConstantContactEnrollment(worker, ccConfig, async () => { throw new ConstantContactProviderError(429); });
  assert.equal((await ccQueue().first()).attempts, 1);
  assert.equal((await ccQueue().first()).status, 'queued');
  await ccQueue().update({ availableAt: new Date(0) });
  await Promise.all([
    processConstantContactEnrollment(worker, ccConfig, sendCC),
    processConstantContactEnrollment(worker, ccConfig, sendCC),
  ]);
  assert.equal(ccDelivered.length, 1);
  const disabled = await customer('disabled-before-delivery', true);
  await ccConnection().update({ enabled: false, revision: randomUUID() });
  await processConstantContactEnrollment(worker, ccConfig, sendCC);
  assert.equal((await ccQueue().where({ customerId: disabled.customerId }).first()).status, 'cancelled');
  await queue().where({ customerId: disabled.customerId }).delete();
  await ccConnection().update({ enabled: true, revision: randomUUID() });
  const revoked = await customer('revoked', true);
  await web.transaction(trx => revokeCustomerMarketingConsent(trx, identity, revoked.customerId, revoked.email));
  await processMailchimpEnrollment(worker, config, send);
  assert.equal((await queue().where({ customerId: revoked.customerId }).first()).status, 'cancelled');

  await processConstantContactEnrollment(worker, ccConfig, sendCC);
  assert.equal((await ccQueue().where({ customerId: revoked.customerId }).first()).status, 'cancelled');
  await ccConnection().update({ trigger: 'first-job-created', revision: randomUUID() });
  await connection.update({ trigger: 'first-job-created', revision: randomUUID() });
  const jobCustomer = await customer('first-job', true);
  const job = (customerId: string) => createJob(web, identity, enabled, {
    workspaceId, submissionId: randomUUID(), customerId, title: 'Fixture repair', postalCode: '10001', primaryOwnerId: null, teamUserIds: [],
  });
  const firstJob = await job(jobCustomer.customerId);
  await job(jobCustomer.customerId);
  const jobEvents = await queue().where({ trigger: 'first-job-created' });
  assert.equal(jobEvents.length, 1);
  assert.equal(jobEvents[0].sourceId, firstJob.jobId);
  await processMailchimpEnrollment(worker, config, send);
  assert.deepEqual(delivered, [{ email: first.email, name: 'first Customer' }, { email: jobCustomer.email, name: 'first-job Customer' }]);

  const ccJobEvents = await ccQueue().where({ trigger: 'first-job-created' });
  assert.equal(ccJobEvents.length, 1);
  assert.equal(ccJobEvents[0].sourceId, firstJob.jobId);
  await processConstantContactEnrollment(worker, ccConfig, sendCC);
  assert.deepEqual(ccDelivered, delivered);

  const downgraded = await customer('downgraded', true);
  await job(downgraded.customerId);
  await db('workspaces').where({ id: workspaceId }).update({ planOverride: null, planOverrideEndsAt: null, planOverrideReason: null, planOverrideId: null });
  await processMailchimpEnrollment(worker, config, send);
  assert.equal((await queue().where({ customerId: downgraded.customerId }).first()).status, 'cancelled');
  await processConstantContactEnrollment(worker, ccConfig, sendCC);
  assert.equal((await ccQueue().where({ customerId: downgraded.customerId }).first()).status, 'cancelled');
  assert.equal(delivered.length, 2);
  assert.deepEqual(ccDelivered, delivered);
  console.log('PASS Mailchimp and Constant Contact enrollment through both triggers, consent, rate-limit retry, concurrent workers, disable and plan downgrade.');
} finally {
  await Promise.all([web.destroy(), worker.destroy(), db.destroy()]);
  if (created) await admin.raw('DROP DATABASE ??', [databaseName]);
  await admin.destroy();
}
