import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './database';
import { up } from './baseline-migrations/202612060001_legal_evidence';
import { up as gateUp } from './baseline-migrations/202612060002_legal_acceptance_gate';
import { up as registrationUp } from './baseline-migrations/202612070001_legal_registration';
import { up as changeUp } from './baseline-migrations/202612070002_legal_change_scheduling';
import { up as publicationUp } from './baseline-migrations/202612070003_legal_change_publication';
import { up as deliveryUp } from './baseline-migrations/202612070004_legal_notice_delivery';
import { up as safeguardsUp } from './baseline-migrations/202612070005_legal_activation_safeguards';
import { up as noticeWorkerUp } from './baseline-migrations/202612070007_legal_notice_worker';
import { archiveLegalDocumentVersion } from './legal-evidence';
import { readLegalGateStatus, readRegistrationDocuments, recordLegalAcceptance } from './legal-gate';
import { scheduleLegalChange } from './legal-change-scheduling';
import { readPublicLegalChange } from './legal-publication';
import { processLegalNoticeDeliveries } from './legal-notice-delivery';
import { activateLegalChange, recordLegalPublicationConfirmation } from './legal-change-activation';
import { retryLegalNoticeAfterCorrection } from './legal-notice-correction';
import { applyRuntimeGrants } from './runtime-roles';

const env = fileURLToPath(new URL('../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL ||
  !new URL(connection).pathname.endsWith('_test') ||
  !['localhost', '127.0.0.1'].includes(new URL(connection).hostname)) {
  throw Error('A separate local TEST_DATABASE_URL ending in _test is required.');
}
const name = `legal_evidence_${randomUUID().replaceAll('-', '')}_test`;
const url = new URL(connection);
url.pathname = `/${name}`;
const owner = createDatabase(connection);
const db = createDatabase(url.toString());
let created = false;
try {
  await owner.raw('CREATE DATABASE ??', [name]);
  created = true;
  await db.schema.createTable('users', table => {
    table.text('id').primary();
    table.text('email').notNullable();
    table.text('termsVersion').notNullable();
    table.timestamp('termsAcceptedAt', { useTz: true }).notNullable();
    table.timestamp('deletionRequestedAt', { useTz: true });
    table.timestamp('suspendedAt', { useTz: true });
  });
  const acceptedAt = new Date('2025-01-02T03:04:05Z');
  await db('users').insert({ id: 'legacy', email: 'current@example.test', termsVersion: 'old', termsAcceptedAt: acceptedAt });
  await db.transaction(up);
  const legacy = await db('legalAcceptanceEvents').where({ userId: 'legacy' }).first();
  assert.equal(legacy.source, 'legacy_backfill');
  assert.equal(legacy.email, 'current@example.test');
  assert.equal(legacy.legacyTermsVersion, 'old');
  assert.equal(legacy.termsDocumentId, null);
  assert.equal(legacy.privacyDocumentId, null);
  assert.equal(legacy.acceptedAt.toISOString(), acceptedAt.toISOString());
  await db('users').insert({ id: 'new', email: 'signup@example.test', termsVersion: 'draft', termsAcceptedAt: acceptedAt });
  assert.equal((await db('legalAcceptanceEvents').where({ userId: 'new' }).first()).source, 'legacy_registration');

  const snapshot = { title: 'Terms', contentsLabel: 'Contents', documentLabel: 'Terms',
    metadata: 'Version 1', notice: null, sections: [{ id: 'one', title: 'One',
      paragraphs: [[{ text: 'Read ' }, { text: 'privacy', href: '/privacy', strong: true }]] }] };
  const terms = await archiveLegalDocumentVersion(db, { kind: 'terms', version: '1', snapshot });
  const privacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '1', snapshot });
  assert.deepEqual((await db('legalDocumentVersions').where({ id: terms }).first()).snapshot, snapshot);
  await assert.rejects(archiveLegalDocumentVersion(db, { kind: 'terms', version: '1', snapshot }));
  await assert.rejects(db('legalDocumentVersions').where({ id: terms }).update({ snapshot: '{}' }));
  await assert.rejects(db('legalDocumentVersions').where({ id: terms }).delete());
  const explicit = { userId: 'new', email: 'signup@example.test', source: 'explicit',
    acceptedAt, termsDocumentId: terms, privacyDocumentId: privacy };
  await db('legalAcceptanceEvents').insert(explicit);
  await assert.rejects(db('legalAcceptanceEvents').insert({ ...explicit, termsDocumentId: privacy }));
  await assert.rejects(db('legalAcceptanceEvents').insert({ ...explicit, privacyDocumentId: randomUUID() }));
  await assert.rejects(db('legalAcceptanceEvents').where({ userId: 'new' }).update({ email: 'changed@example.test' }));
  await assert.rejects(db('legalAcceptanceEvents').where({ userId: 'new' }).delete());

  await db('users').where({ id: 'new' }).delete();
  assert.ok(await db('legalAccountDeletions').where({ userId: 'new' }).first());
  await assert.rejects(db('legalAcceptanceEvents').where({ userId: 'new' }).delete());
  await assert.rejects(db('legalAccountDeletions').where({ userId: 'new' }).update({ deletedAt: '2000-01-01' }));
  await db('legalAcceptanceEvents').insert({ userId: 'expired', email: 'expired@example.test',
    source: 'legacy_backfill', acceptedAt, legacyTermsVersion: 'old' });
  await db('legalAccountDeletions').insert({ userId: 'expired', deletedAt: db.raw("clock_timestamp() - interval '2 years' - interval '1 minute'") });
  await db('legalAcceptanceEvents').insert({ userId: 'not-yet-expired', email: 'not-yet@example.test',
    source: 'legacy_backfill', acceptedAt, legacyTermsVersion: 'old' });
  await db('legalAccountDeletions').insert({ userId: 'not-yet-expired', deletedAt: db.raw("clock_timestamp() - interval '2 years' + interval '1 minute'") });
  assert.equal((await db.raw('SELECT purge_expired_legal_evidence() AS deleted')).rows[0].deleted, 1);
  assert.equal(await db('legalAcceptanceEvents').where({ userId: 'expired' }).first(), undefined);
  assert.equal(await db('legalAccountDeletions').where({ userId: 'expired' }).first(), undefined);
  assert.ok(await db('legalAcceptanceEvents').where({ userId: 'new' }).first());
  assert.ok(await db('legalAcceptanceEvents').where({ userId: 'legacy' }).first());
  assert.ok(await db('legalAcceptanceEvents').where({ userId: 'not-yet-expired' }).first());

  await db.transaction(gateUp);
  assert.deepEqual(await readLegalGateStatus(db, 'legacy'), { enabled: false });
  assert.equal(await readRegistrationDocuments(db), null);
  assert.equal(await recordLegalAcceptance(db, 'legacy', terms, privacy), false);
  await assert.rejects(db('legalGateSettings').where({ id: 1 }).update({ enabled: true }));
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true, termsDocumentId: terms, privacyDocumentId: privacy });
  assert.deepEqual(await readRegistrationDocuments(db), { termsDocumentId: terms, privacyDocumentId: privacy });
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: false });
  assert.deepEqual(await readRegistrationDocuments(db), { termsDocumentId: terms, privacyDocumentId: privacy });
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true });
  assert.deepEqual(await readLegalGateStatus(db, 'legacy'), {
    enabled: true, termsDocumentId: terms, privacyDocumentId: privacy, accepted: false,
  });
  assert.equal(await recordLegalAcceptance(db, 'legacy', privacy, terms), false);
  assert.equal(await recordLegalAcceptance(db, 'missing', terms, privacy), false);
  await db('users').insert({ id: 'suspended', email: 'suspended@example.test', termsVersion: 'draft',
    termsAcceptedAt: acceptedAt, suspendedAt: new Date() });
  assert.equal(await recordLegalAcceptance(db, 'suspended', terms, privacy), false);
  await db('users').where({ id: 'legacy' }).update({ email: 'updated@example.test' });
  assert.equal(await recordLegalAcceptance(db, 'legacy', terms, privacy), true);
  assert.equal(await recordLegalAcceptance(db, 'legacy', terms, privacy), true);
  const explicitEvents = await db('legalAcceptanceEvents').where({ userId: 'legacy', source: 'explicit' });
  assert.equal(explicitEvents.length, 1);
  assert.equal(explicitEvents[0].email, 'updated@example.test');
  assert.equal((await db('legalAcceptanceEvents').where({ userId: 'legacy', source: 'legacy_backfill' }).first()).email, 'current@example.test');
  const accepted = await readLegalGateStatus(db, 'legacy');
  assert.ok(accepted.enabled);
  assert.equal(accepted.accepted, true);
  const otherPrivacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '2', snapshot });
  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: otherPrivacy });
  assert.equal(await recordLegalAcceptance(db, 'legacy', terms, privacy), false);
  assert.deepEqual(await readLegalGateStatus(db, 'legacy'), {
    enabled: true, termsDocumentId: terms, privacyDocumentId: otherPrivacy, accepted: false,
  });
  await db('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: privacy });

  const roles = await db('pg_roles').whereIn('rolname',
    ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  for (const reapply of [false, true]) {
    if (reapply) await applyRuntimeGrants(db);
    for (const role of roles) {
      for (const table of ['legalAcceptanceEvents', 'legalAccountDeletions', 'legalGateSettings']) {
        const { rows: [{ read, write }] } = await db.raw<{ rows: { read: boolean; write: boolean }[] }>(
          'SELECT has_table_privilege(?, ?, ?) AS read, has_table_privilege(?, ?, ?) AS write',
          [role, `public."${table}"`, 'SELECT', role, `public."${table}"`, 'INSERT, UPDATE, DELETE, TRUNCATE'],
        );
        assert.equal(read, false, `${role} can read ${table}`);
        assert.equal(write, false, `${role} can modify ${table}`);
      }
      const { rows: [{ execute }] } = await db.raw<{ rows: { execute: boolean }[] }>(
        'SELECT has_function_privilege(?, ?, ?) AS execute', [role, 'public.purge_expired_legal_evidence()', 'EXECUTE'],
      );
      assert.equal(execute, role === 'salesmora_worker');
      for (const signature of ['public.legal_gate_status(text)', 'public.record_legal_acceptance(text,uuid,uuid)']) {
        const { rows: [{ allowed }] } = await db.raw<{ rows: { allowed: boolean }[] }>(
          'SELECT has_function_privilege(?, ?, ?) AS allowed', [role, signature, 'EXECUTE'],
        );
        assert.equal(allowed, role === 'salesmora_web');
      }
      const { rows: [{ read, write }] } = await db.raw<{ rows: { read: boolean; write: boolean }[] }>(
        `SELECT has_table_privilege(?, 'public."legalDocumentVersions"', 'SELECT') AS read,
          has_table_privilege(?, 'public."legalDocumentVersions"', 'INSERT, UPDATE, DELETE, TRUNCATE') AS write`,
        [role, role],
      );
      assert.equal(read, role === 'salesmora_web');
      assert.equal(write, false);
    }
  }
  if (roles.includes('salesmora_web')) {
    await db.transaction(async trx => {
      await trx.raw('SET LOCAL ROLE salesmora_web');
      await trx('users').insert({ id: 'runtime', email: 'runtime@example.test', termsVersion: 'draft', termsAcceptedAt: acceptedAt });
      assert.deepEqual(await readLegalGateStatus(trx, 'runtime'), {
        enabled: true, termsDocumentId: terms, privacyDocumentId: privacy, accepted: false,
      });
      assert.equal(await recordLegalAcceptance(trx, 'runtime', terms, privacy), true);
    });
    assert.equal((await db('legalAcceptanceEvents').where({ userId: 'runtime' }).first()).source, 'legacy_registration');
  }
  if (roles.includes('salesmora_worker')) {
    await db.transaction(async trx => {
      await trx.raw('SET LOCAL ROLE salesmora_worker');
      assert.equal((await trx.raw('SELECT public.purge_expired_legal_evidence() AS deleted')).rows[0].deleted, 0);
      if (roles.includes('salesmora_web')) await trx('users').where({ id: 'runtime' }).delete();
    });
    if (roles.includes('salesmora_web')) assert.ok(await db('legalAccountDeletions').where({ userId: 'runtime' }).first());
  }

  await db.transaction(registrationUp);
  const signup = { id: 'versioned-signup', email: 'versioned@example.test', termsVersion: 'legacy',
    termsAcceptedAt: acceptedAt, signupTermsDocumentId: terms, signupPrivacyDocumentId: privacy };
  await db.transaction(async trx => {
    if (roles.includes('salesmora_web')) await trx.raw('SET LOCAL ROLE salesmora_web');
    await trx('users').insert(signup);
  });
  const signedUp = await db('users').where({ id: signup.id }).first();
  const signupEvent = await db('legalAcceptanceEvents').where({ userId: signup.id }).first();
  assert.equal(signedUp.termsVersion, '1');
  assert.equal(signupEvent.source, 'explicit');
  assert.equal(signupEvent.termsDocumentId, terms);
  assert.equal(signupEvent.privacyDocumentId, privacy);
  assert.equal(signupEvent.email, signup.email);
  assert.equal(signupEvent.acceptedAt.toISOString(), signedUp.termsAcceptedAt.toISOString());
  for (const [id, overrides] of [
    ['missing-versions', { signupTermsDocumentId: null, signupPrivacyDocumentId: null }],
    ['stale-versions', { signupPrivacyDocumentId: otherPrivacy }],
  ] as const) {
    await assert.rejects(db('users').insert({ ...signup, id, ...overrides }));
    assert.equal(await db('users').where({ id }).first(), undefined);
    assert.equal(await db('legalAcceptanceEvents').where({ userId: id }).first(), undefined);
  }
  await assert.rejects(db.transaction(async trx => {
    await trx('users').insert({ ...signup, id: 'rolled-back-signup' });
    throw Error('Simulate account creation failure');
  }));
  assert.equal(await db('legalAcceptanceEvents').where({ userId: 'rolled-back-signup' }).first(), undefined);
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: false, termsDocumentId: null, privacyDocumentId: null });
  assert.equal(await readRegistrationDocuments(db), null);
  await db('users').insert({ id: 'legacy-signup', email: 'legacy@example.test', termsVersion: 'old', termsAcceptedAt: acceptedAt });
  assert.equal((await db('legalAcceptanceEvents').where({ userId: 'legacy-signup' }).first()).source, 'legacy_registration');
  await assert.rejects(db('users').insert({ ...signup, id: 'unconfigured-signup' }));
  await db('legalGateSettings').where({ id: 1 }).update({ termsDocumentId: terms });
  await assert.rejects(readRegistrationDocuments(db));

  await db.transaction(changeUp);
  await db.transaction(publicationUp);
  await db.transaction(deliveryUp);
  await db.transaction(safeguardsUp);
  await db.transaction(noticeWorkerUp);
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true, termsDocumentId: terms, privacyDocumentId: privacy });
  const proposal = { termsDocumentId: terms, privacyDocumentId: otherPrivacy,
    effectiveAt: new Date(Date.now() + 31 * 86400_000), mode: 'normal' as const,
    reason: 'Fictional policy update', approvedBy: 'fictional-staff-id',
    expectedCurrent: { termsDocumentId: terms, privacyDocumentId: privacy } };
  await db('users').insert({ ...signup, id: 'notice-cancel-race', email: 'race@example.test' });
  await db('users').insert({ ...signup, id: 'notice-invalid-email', email: 'not-an-email' });
  await db('users').insert({ ...signup, id: 'notice-worker-guard', email: 'guard@example.test' });
  await assert.rejects(scheduleLegalChange(db, { ...proposal, effectiveAt: new Date(Date.now() + 29 * 86400_000) }));
  await assert.rejects(scheduleLegalChange(db, { ...proposal, privacyDocumentId: privacy }));
  await assert.rejects(scheduleLegalChange(db, { ...proposal, expectedCurrent: { termsDocumentId: terms, privacyDocumentId: otherPrivacy } }));
  await assert.rejects(scheduleLegalChange(db, { ...proposal, termsDocumentId: privacy }));
  await assert.rejects(db.transaction(async trx => {
    await scheduleLegalChange(trx, proposal);
    throw Error('Simulate publication rollback');
  }));
  assert.equal(await readPublicLegalChange(db), null);
  assert.equal(await db('legalChangePublications').count('* as count').first().then(row => Number(row?.count)), 0);
  const signupTransaction = await db.transaction();
  let schedule: ReturnType<typeof scheduleLegalChange> | undefined;
  try {
    await signupTransaction('users').insert({ ...signup, id: 'signup-before-announcement', email: 'before@example.test' });
    schedule = scheduleLegalChange(db, proposal);
    const early = await Promise.race([schedule.then(() => 'finished'), new Promise(resolve => setTimeout(() => resolve('blocked'), 200))]);
    assert.equal(early, 'blocked', 'Announcement must wait for an in-flight signup');
    await signupTransaction.commit();
  } catch (error) {
    await signupTransaction.rollback();
    throw error;
  }
  assert.ok(schedule);
  const scheduled = await schedule;
  const change = await db('legalDocumentChanges').where({ id: scheduled.id }).first();
  assert.equal(change.mode, 'normal');
  assert.equal(change.approvedBy, proposal.approvedBy);
  assert.equal(change.previousTermsDocumentId, terms);
  assert.equal(change.previousPrivacyDocumentId, privacy);
  assert.equal(change.announcedAt.toISOString(), scheduled.announcedAt.toISOString());
  const published = await readPublicLegalChange(db);
  assert.ok(published);
  assert.equal(published.id, scheduled.id);
  assert.equal(published.termsChanged, false);
  assert.equal(published.privacyChanged, true);
  assert.equal(published.status, 'scheduled');
  assert.equal(await readPublicLegalChange(db, 'not-a-uuid'), null);
  assert.equal(await readPublicLegalChange(db, randomUUID()), null);
  await assert.rejects(db('legalChangePublications').where({ changeId: scheduled.id }).delete());
  await db('legalChangeRecipients').where({ changeId: scheduled.id }).update({ nextDeliveryAt: db.raw("clock_timestamp() + interval '30 days'") });
  const ready = (userId: string) => db('legalChangeRecipients').where({ changeId: scheduled.id, userId })
    .update({ nextDeliveryAt: db.raw('clock_timestamp()') });
  await applyRuntimeGrants(db);
  const asWorker = async <T>(run: (trx: typeof db) => Promise<T>) => db.transaction(async trx => {
    await trx.raw('SET LOCAL ROLE salesmora_worker');
    return run(trx);
  });
  await ready('legacy');
  const sent: { to: string; idempotencyKey: string; text: string }[] = [];
  const concurrentDelivery = await Promise.all([0, 1].map(() => asWorker(trx => processLegalNoticeDeliveries(trx, 'https://salesmora.ai', async message => {
    sent.push(message);
    return { providerMessageId: 'fictional-receipt' };
  }, 1))));
  assert.equal(concurrentDelivery.reduce((count, result) => count + result.accepted, 0), 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.to, 'updated@example.test');
  assert.match(sent[0]!.text, new RegExp(`/legal-changes/${scheduled.id}/documents/${otherPrivacy}`));
  const acceptedNotice = await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'legacy' }).first();
  assert.equal(acceptedNotice.deliveryStatus, 'accepted');
  assert.ok(acceptedNotice.providerAcceptedAt >= acceptedNotice.firstDeliveryAttemptAt);
  await assert.rejects(asWorker(trx => trx('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'legacy' })
    .update({ providerAcceptedAt: new Date('2000-01-01') })));
  const { rows: [{ canChangeStatus, canChangeDeliveryId, canUpdateGate }] } = await db.raw<{
    rows: { canChangeStatus: boolean; canChangeDeliveryId: boolean; canUpdateGate: boolean }[];
  }>(`SELECT has_column_privilege('salesmora_worker', 'public."legalDocumentChanges"', 'status', 'UPDATE') AS "canChangeStatus",
    has_column_privilege('salesmora_worker', 'public."legalChangeRecipients"', 'deliveryId', 'UPDATE') AS "canChangeDeliveryId",
    has_table_privilege('salesmora_worker', 'public."legalGateSettings"', 'UPDATE') AS "canUpdateGate"`);
  assert.equal(canChangeStatus || canChangeDeliveryId || canUpdateGate, false);
  const guard = { changeId: scheduled.id, userId: 'notice-worker-guard' };
  await asWorker(trx => trx('legalChangeRecipients').where(guard).update({
    deliveryAttempts: 1, firstDeliveryAttemptAt: new Date('2000-01-01'), deliveryEmail: 'guard@example.test',
    deliveryMessage: JSON.stringify({ subject: 'Fixture', text: 'Fixture', html: '<p>Fixture</p>' }),
  }));
  await asWorker(trx => trx('legalChangeRecipients').where(guard).update({
    deliveryStatus: 'accepted', providerAcceptedAt: new Date('2000-01-01'), providerMessageId: 'fictional-receipt',
  }));
  const guarded = await db('legalChangeRecipients').where(guard).first();
  assert.ok(guarded.firstDeliveryAttemptAt.getTime() >= Date.now() - 60_000);
  assert.ok(guarded.providerAcceptedAt.getTime() >= guarded.firstDeliveryAttemptAt.getTime());
  await db('users').where({ id: guard.userId }).delete();
  await ready('versioned-signup');
  let firstDelivery: { to: string; idempotencyKey: string; text: string } | undefined;
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async message => {
    firstDelivery = message;
    throw Error('Simulate an uncertain provider response');
  }, 1)).retryPending, 1);
  await ready('versioned-signup');
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async message => {
    assert.deepEqual(message, firstDelivery);
    return { providerMessageId: 'fictional-retry-receipt' };
  }, 1)).accepted, 1);
  await ready('legacy-signup');
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async () => { throw Error('Unavailable'); }, 1)).retryPending, 1);
  await db('users').where({ id: 'legacy-signup' }).update({ email: 'corrected@example.test' });
  await ready('legacy-signup');
  const attention: { deliveryId: string; issue: string }[] = [];
  const changedResult = await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async () => { throw Error('Unexpected send'); }, 1,
    event => attention.push(event));
  assert.equal(changedResult.needsAttention, 1, JSON.stringify({
    changedResult,
    recipient: await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'legacy-signup' })
      .first('deliveryStatus', 'deliveryIssue', 'deliveryAttempts', 'nextDeliveryAt'),
  }));
  assert.equal((await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'legacy-signup' }).first()).deliveryIssue, 'email_changed');
  assert.deepEqual(attention, [{ deliveryId: (await db('legalChangeRecipients')
    .where({ changeId: scheduled.id, userId: 'legacy-signup' }).first()).deliveryId, issue: 'email_changed' }]);
  const correction = { changeId: scheduled.id, userId: 'legacy-signup', actorId: 'fictional-staff-id', reason: 'Correct the account email' };
  await retryLegalNoticeAfterCorrection(db, correction);
  const audit = await db('legalNoticeCorrections').where({ changeId: scheduled.id, userId: correction.userId }).first();
  assert.equal(audit.previousIssue, 'email_changed');
  assert.equal(audit.actorId, correction.actorId);
  assert.ok(audit.previousMessage.text);
  await assert.rejects(db('legalNoticeCorrections').where({ id: audit.id }).update({ reason: 'Changed' }));
  await assert.rejects(retryLegalNoticeAfterCorrection(db, correction));
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async message => {
    assert.equal(message.to, 'corrected@example.test');
    assert.notEqual(message.idempotencyKey, `legal-change-${audit.previousDeliveryId}`);
    return { providerMessageId: 'fictional-correction-receipt' };
  }, 1)).accepted, 1);
  await ready('suspended');
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async () => { throw Error('Unavailable'); }, 1)).retryPending, 1);
  await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'suspended' })
    .update({ firstDeliveryAttemptAt: db.raw("clock_timestamp() - interval '24 hours'"), nextDeliveryAt: db.raw('clock_timestamp()') });
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async () => { throw Error('Unexpected send'); }, 1)).needsAttention, 1);
  assert.equal((await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'suspended' }).first()).deliveryIssue, 'retry_window_expired');
  await ready('notice-invalid-email');
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async () => { throw Error('Unexpected send'); }, 1)).needsAttention, 1);
  const invalidNotice = await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'notice-invalid-email' }).first();
  assert.equal(invalidNotice.deliveryIssue, 'invalid_email');
  assert.equal(invalidNotice.deliveryAttempts, 0);
  await assert.rejects(retryLegalNoticeAfterCorrection(db, { ...correction, userId: 'notice-invalid-email' }));
  await db('users').where({ id: 'notice-invalid-email' }).update({ email: 'fixed@example.test' });
  await retryLegalNoticeAfterCorrection(db, { ...correction, userId: 'notice-invalid-email' });
  await db('users').where({ id: 'notice-invalid-email' }).delete();
  assert.equal(await db('legalNoticeCorrections').where({ changeId: scheduled.id, userId: 'notice-invalid-email' }).first(), undefined);
  const recipients = await db('legalChangeRecipients').where({ changeId: scheduled.id }).pluck<string[]>('userId');
  assert.ok(recipients.includes('signup-before-announcement'));
  assert.deepEqual(recipients.sort(), (await db('users').pluck<string[]>('id')).sort());
  await db('users').where({ id: 'signup-before-announcement' }).delete();
  assert.equal(await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'signup-before-announcement' }).first(), undefined);
  await db('users').insert({ ...signup, id: 'signup-after-announcement', email: 'after@example.test' });
  assert.equal(await db('legalChangeRecipients').where({ changeId: scheduled.id, userId: 'signup-after-announcement' }).first(), undefined);
  await assert.rejects(scheduleLegalChange(db, proposal));
  await assert.rejects(db('legalDocumentChanges').where({ id: scheduled.id }).update({ reason: 'Changed' }));
  await assert.rejects(db('legalDocumentChanges').where({ id: scheduled.id }).delete());
  await ready('notice-cancel-race');
  let startSend!: () => void;
  let finishSend!: () => void;
  const sending = new Promise<void>(resolve => { startSend = resolve; });
  const release = new Promise<void>(resolve => { finishSend = resolve; });
  const delivery = asWorker(trx => processLegalNoticeDeliveries(trx, 'https://salesmora.ai', async () => {
    startSend();
    await release;
    return { providerMessageId: 'fictional-race-receipt' };
  }, 1));
  await sending;
  const cancellation = db('legalDocumentChanges').where({ id: scheduled.id }).update({ status: 'cancelled' }).then(() => undefined);
  try {
    const earlyCancel = await Promise.race([cancellation.then(() => 'finished'), new Promise(resolve => setTimeout(() => resolve('blocked'), 200))]);
    assert.equal(earlyCancel, 'blocked', 'Cancellation must wait for an in-flight send');
  } finally { finishSend(); }
  assert.equal((await delivery).accepted, 1);
  await cancellation;
  assert.deepEqual(await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async () => { throw Error('Cancelled change must not send'); }, 1),
    { accepted: 0, retryPending: 0, needsAttention: 0 });
  assert.equal(await readPublicLegalChange(db), null);
  assert.equal((await readPublicLegalChange(db, scheduled.id))?.status, 'cancelled');
  await assert.rejects(db('legalDocumentChanges').where({ id: scheduled.id }).update({ status: 'scheduled' }));
  const boundaryId = randomUUID();
  const boundary = `INSERT INTO "legalDocumentChanges"
    (id, "termsDocumentId", "privacyDocumentId", "previousTermsDocumentId", "previousPrivacyDocumentId",
      "announcedAt", "effectiveAt", mode, reason, "approvedBy")
    VALUES (?, ?, ?, ?, ?, now(), now() + interval '720 hours' - ?::interval, 'normal', 'Boundary test', 'staff')`;
  await assert.rejects(db.raw(boundary, [boundaryId, terms, otherPrivacy, terms, privacy, '1 millisecond']));
  await db.raw(boundary, [boundaryId, terms, otherPrivacy, terms, privacy, '0 milliseconds']);
  assert.equal(await readPublicLegalChange(db, boundaryId), null);
  await db('legalDocumentChanges').where({ id: boundaryId }).update({ status: 'cancelled' });
  await assert.rejects(scheduleLegalChange(db, { ...proposal, mode: 'urgent', effectiveAt: new Date(Date.now() + 3600_000) }));
  await assert.rejects(db('legalDocumentChanges').insert({
    id: randomUUID(), termsDocumentId: terms, privacyDocumentId: otherPrivacy,
    previousTermsDocumentId: terms, previousPrivacyDocumentId: privacy,
    announcedAt: new Date(), effectiveAt: new Date(Date.now() + 3600_000), mode: 'urgent', reason: 'Missing basis', approvedBy: 'staff',
  }));
  const urgent = { ...proposal, mode: 'urgent' as const, urgentBasis: 'security' as const, reason: 'Fictional security issue',
    effectiveAt: new Date(Date.now() + 3600_000) };
  const concurrent = await Promise.allSettled([scheduleLegalChange(db, urgent), scheduleLegalChange(db, urgent)]);
  assert.equal(concurrent.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(concurrent.filter(result => result.status === 'rejected').length, 1);
  const urgentChange = await db('legalDocumentChanges').where({ status: 'scheduled' }).first();
  assert.equal(urgentChange.mode, 'urgent');
  assert.equal(urgentChange.urgentBasis, 'security');
  assert.equal(urgentChange.reason, urgent.reason);
  assert.equal(urgentChange.approvedBy, urgent.approvedBy);
  await applyRuntimeGrants(db);
  for (const role of roles) {
    for (const table of ['legalDocumentChanges', 'legalChangeRecipients', 'legalChangePublications', 'legalPublicationConfirmations', 'legalNoticeCorrections']) {
      const { rows: [{ read, write }] } = await db.raw<{ rows: { read: boolean; write: boolean }[] }>(
        'SELECT has_table_privilege(?, ?, ?) AS read, has_table_privilege(?, ?, ?) AS write',
        [role, `public."${table}"`, 'SELECT', role, `public."${table}"`, 'INSERT, UPDATE, DELETE, TRUNCATE'],
      );
      assert.equal(read, false, `${role} can read ${table}`);
      assert.equal(write, false, `${role} can modify ${table}`);
    }
    const { rows: [{ allowed }] } = await db.raw<{ rows: { allowed: boolean }[] }>(
      'SELECT has_function_privilege(?, ?, ?) AS allowed', [role, 'public.legal_public_change(uuid)', 'EXECUTE'],
    );
    assert.equal(allowed, role === 'salesmora_web');
  }
  if (roles.includes('salesmora_web')) {
    await db.transaction(async trx => {
      await trx.raw('SET LOCAL ROLE salesmora_web');
      assert.equal((await readPublicLegalChange(trx))?.id, urgentChange.id);
      assert.equal((await readPublicLegalChange(trx, scheduled.id))?.status, 'cancelled');
      assert.equal(await readPublicLegalChange(trx, boundaryId), null);
    });
  }
  await assert.rejects(activateLegalChange(db, urgentChange.id, 'https://salesmora.ai'));
  await db('legalDocumentChanges').where({ id: urgentChange.id }).update({ status: 'cancelled' });
  const readyChange = randomUUID();
  await db.raw(`INSERT INTO public."legalDocumentChanges"
    (id, "termsDocumentId", "privacyDocumentId", "previousTermsDocumentId", "previousPrivacyDocumentId",
      "announcedAt", "effectiveAt", mode, reason, "approvedBy")
    VALUES (?, ?, ?, ?, ?, clock_timestamp() - interval '62 days', clock_timestamp() - interval '31 days',
      'normal', 'Fictional approved update', 'fictional-staff-id')`, [readyChange, terms, otherPrivacy, terms, privacy]);
  await db('legalChangePublications').insert({ changeId: readyChange });
  await db('legalChangeRecipients').insert({ changeId: readyChange, userId: 'legacy' });
  await assert.rejects(activateLegalChange(db, readyChange, 'https://ready.example.test'));
  await recordLegalPublicationConfirmation(db, readyChange, 'https://ready.example.test');
  await assert.rejects(activateLegalChange(db, readyChange, 'https://ready.example.test'));
  await assert.rejects(db('legalPublicationConfirmations').where({ changeId: readyChange }).update({ origin: 'https://other.example.test' }));
  await db('legalPublicationConfirmations').insert({
    changeId: readyChange, origin: 'https://old.example.test', confirmedAt: db.raw("clock_timestamp() - interval '31 days'"),
  });
  await assert.rejects(activateLegalChange(db, readyChange, 'https://old.example.test'));
  await db('legalChangeRecipients').where({ changeId: readyChange, userId: 'legacy' }).update({
    deliveryStatus: 'accepted', deliveryAttempts: 1, deliveryEmail: 'updated@example.test',
    deliveryMessage: JSON.stringify({ subject: 'Test', text: 'Test', html: 'Test' }),
    firstDeliveryAttemptAt: db.raw("clock_timestamp() - interval '31 days'"),
    providerAcceptedAt: db.raw("clock_timestamp() - interval '29 days'"), providerMessageId: 'fictional-receipt',
  });
  await assert.rejects(activateLegalChange(db, readyChange, 'https://old.example.test'));
  await db('legalChangeRecipients').where({ changeId: readyChange, userId: 'legacy' })
    .update({ providerAcceptedAt: db.raw("clock_timestamp() - interval '30 days' + interval '1 minute'") });
  await assert.rejects(activateLegalChange(db, readyChange, 'https://old.example.test'));
  await db('legalChangeRecipients').where({ changeId: readyChange, userId: 'legacy' })
    .update({ providerAcceptedAt: db.raw("clock_timestamp() - interval '30 days' - interval '1 second'") });
  const activationSignup = await db.transaction();
  let activations: Promise<PromiseSettledResult<void>[]> | undefined;
  try {
    await activationSignup('users').insert({ ...signup, id: 'signup-before-activation', email: 'activation@example.test' });
    activations = Promise.allSettled([activateLegalChange(db, readyChange, 'https://old.example.test'),
      activateLegalChange(db, readyChange, 'https://old.example.test')]);
    const early = await Promise.race([activations.then(() => 'finished'), new Promise(resolve => setTimeout(() => resolve('blocked'), 200))]);
    assert.equal(early, 'blocked', 'Activation must wait for an in-flight signup');
    await activationSignup.commit();
  } catch (error) {
    await activationSignup.rollback();
    throw error;
  }
  assert.ok(activations);
  const activationResults = await activations;
  assert.equal(activationResults.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(activationResults.filter(result => result.status === 'rejected').length, 1);
  assert.equal((await db('legalAcceptanceEvents').where({ userId: 'signup-before-activation' }).first()).privacyDocumentId, privacy);
  assert.equal(await db('legalChangeRecipients').where({ changeId: readyChange, userId: 'signup-before-activation' }).first(), undefined);
  assert.equal((await db('legalDocumentChanges').where({ id: readyChange }).first()).status, 'activated');
  const updatedGate = await readLegalGateStatus(db, 'legacy');
  assert.ok(updatedGate.enabled);
  assert.equal(updatedGate.privacyDocumentId, otherPrivacy);
  assert.equal(updatedGate.accepted, false);
  await assert.rejects(activateLegalChange(db, readyChange, 'https://old.example.test'));
  const urgentPast = randomUUID();
  await db.raw(`INSERT INTO public."legalDocumentChanges"
    (id, "termsDocumentId", "privacyDocumentId", "previousTermsDocumentId", "previousPrivacyDocumentId",
      "announcedAt", "effectiveAt", mode, "urgentBasis", reason, "approvedBy")
    VALUES (?, ?, ?, ?, ?, clock_timestamp() - interval '2 hours', clock_timestamp() - interval '1 hour',
      'urgent', 'security', 'Fictional urgent update', 'fictional-staff-id')`, [urgentPast, terms, privacy, terms, otherPrivacy]);
  await db('legalChangePublications').insert({ changeId: urgentPast });
  await db('legalChangeRecipients').insert({ changeId: urgentPast, userId: 'legacy' });
  await activateLegalChange(db, urgentPast, 'https://old.example.test');
  assert.equal((await db('legalDocumentChanges').where({ id: urgentPast }).first()).status, 'activated');
  assert.equal((await processLegalNoticeDeliveries(db, 'https://salesmora.ai', async message => {
    assert.match(message.text, /urgent legal or security update/);
    return { providerMessageId: 'fictional-urgent-receipt' };
  }, 1)).accepted, 1);
  console.log('Legal evidence rehearsal passed.');
} finally {
  await db.destroy();
  if (created) await owner.raw('DROP DATABASE ??', [name]);
  await owner.destroy();
}
