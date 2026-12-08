import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { makeSignature, symmetricEncrypt } from 'better-auth/crypto';
import { NextRequest } from 'next/server';
import { createDatabase } from '@salesmora/data/database';
import { migrateFreshBaseline } from '@salesmora/data/baseline-runner';
import { archiveLegalDocumentVersion } from '@salesmora/data/legal-evidence';
import { invitationTokenHash } from '@salesmora/data/invitation-tokens';
import { processLegalNoticeDeliveries } from '@salesmora/data/legal-notice-delivery';
import { scheduleLegalChange } from '../../../../packages/data/src/legal-change-scheduling';
import { applyAdminAuditGrants, applyAdminIdentityGrants, applyRuntimeGrants } from '../../../../packages/data/src/runtime-roles';

const envFile = fileURLToPath(new URL('../../../../.env.local', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const ownerURL = process.env.TEST_DATABASE_URL;
if (!ownerURL || ownerURL === process.env.DATABASE_URL || !new URL(ownerURL).pathname.endsWith('_test') ||
  !['localhost', '127.0.0.1'].includes(new URL(ownerURL).hostname) ||
  !process.env.DB_ADMIN_APP_PASSWORD || !process.env.DB_WORKER_PASSWORD) {
  throw Error('A separate local test database and admin and worker runtime roles are required.');
}
const name = `legal_staff_${randomUUID().replaceAll('-', '')}_test`;
const databaseURL = new URL(ownerURL);
databaseURL.pathname = `/${name}`;
const adminURL = new URL(databaseURL);
adminURL.username = 'salesmora_admin_app';
adminURL.password = process.env.DB_ADMIN_APP_PASSWORD;
process.env.ADMIN_DATABASE_URL = adminURL.href;
process.env.ADMIN_AUTH_URL = 'http://localhost:3003';
const authSecret = randomUUID() + randomUUID();
process.env.ADMIN_AUTH_SECRET = authSecret;
process.env.ADMIN_LEGAL_PUBLIC_ORIGIN = 'https://salesmora.ai';

const owner = createDatabase(ownerURL);
let cleanupDb: ReturnType<typeof createDatabase> | undefined;
let admin: ReturnType<typeof createDatabase> | undefined;
let worker: ReturnType<typeof createDatabase> | undefined;
let runtimeDb: ReturnType<typeof createDatabase> | undefined;
let authPool: { end(): Promise<void> } | undefined;
let browserServer: ChildProcess | undefined;
let nextEnvBefore: string | undefined;
const nextEnvFile = fileURLToPath(new URL('../../next-env.d.ts', import.meta.url));
let created = false;
try {
  await owner.raw('CREATE DATABASE ??', [name]);
  created = true;
  const db = createDatabase(databaseURL.href);
  cleanupDb = db;
  const migrationDirectory = fileURLToPath(new URL('../../../../packages/data/src/baseline-migrations', import.meta.url));
  const previousMigrations = readdirSync(migrationDirectory)
    .filter(file => file.endsWith('.ts') && file <= '202612070008_legal_staff_cancellation.ts').sort();
  for (const migration of previousMigrations) {
    await db.migrate.up({ directory: migrationDirectory, name: migration, loadExtensions: ['.ts'], schemaName: 'public' });
  }
  await applyRuntimeGrants(db);
  const { up: scheduleMigration } = await import('../../../../packages/data/src/baseline-migrations/202612070009_legal_staff_scheduling');
  await assert.rejects(db.transaction(async trx => {
    await scheduleMigration(trx);
    throw Error('Simulated migration failure');
  }), /Simulated migration failure/);
  const { rows: [{ absent }] } = await db.raw<{ rows: { absent: boolean }[] }>(
    "SELECT to_regprocedure('public.schedule_legal_change(text,text)') IS NULL AS absent",
  );
  assert.equal(absent, true);
  await migrateFreshBaseline(db);
  await applyRuntimeGrants(db);
  await migrateFreshBaseline(db);
  assert.equal((await db('legalGateSettings').where({ id: 1 }).first()).enabled, false);
  await applyAdminIdentityGrants(db);
  await applyAdminAuditGrants(db);
  admin = createDatabase(adminURL.href);
  const { createAdminLegalPublicationService } = await import('./admin-legal-publication');
  const service = createAdminLegalPublicationService(admin);
  const secret = randomUUID().replaceAll('-', '').repeat(2);
  const now = new Date();
  async function staff(role: 'super_admin' | 'billing') {
    const userId = randomUUID(), sessionId = randomUUID(), token = randomUUID();
    const email = `${userId}@example.test`;
    await db.withSchema('admin').table('staffUsers').insert({ id: userId, name: 'Fictional staff', email, createdAt: now, updatedAt: now });
    await db.withSchema('admin').table('staffRoleAssignments').insert({ id: randomUUID(), userId, role });
    await db.withSchema('admin').table('staffSessions').insert({
      id: sessionId, userId, token, createdAt: now, updatedAt: now, expiresAt: new Date(Date.now() + 60 * 60_000),
    });
    if (role === 'super_admin') await db.withSchema('admin').table('staffTwoFactors').insert({
      id: randomUUID(), userId, verified: true,
      secret: await symmetricEncrypt({ key: authSecret, data: secret }),
      backupCodes: await symmetricEncrypt({ key: authSecret, data: '[]' }),
    });
    return { userId, sessionId, accessEmail: email, token };
  }
  function totp() {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const digest = createHmac('sha1', Buffer.from(secret)).update(counter).digest();
    const offset = digest[digest.length - 1] & 15;
    return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
  }
  const superAdmin = await staff('super_admin');
  const cancelledReviewer = await staff('super_admin');
  const revokedReviewer = await staff('super_admin');
  const duplicateReviewer = await staff('super_admin');
  const cancellationReviewer = await staff('super_admin');
  const staleCancellationReviewer = await staff('super_admin');
  const scheduleReviewer = await staff('super_admin');
  const staleScheduleReviewer = await staff('super_admin');
  const shortNoticeReviewer = await staff('super_admin');
  const concurrentScheduleReviewer = await staff('super_admin');
  const urgentScheduleReviewer = await staff('super_admin');
  const correctionReviewer = await staff('super_admin');
  const staleCorrectionReviewer = await staff('super_admin');
  const apiScheduleReviewer = await staff('super_admin');
  const apiCorrectionReviewer = await staff('super_admin');
  const cancelledCorrectionReviewer = await staff('super_admin');
  const urgentCorrectionReviewer = await staff('super_admin');
  const browserReviewer = await staff('super_admin');
  const billing = await staff('billing');
  const snapshot = (title: string) => ({ title, contentsLabel: 'Contents', documentLabel: title, metadata: 'Version 1',
    notice: null, sections: [{ id: 'one', title: 'Example', paragraphs: [[{ text: 'Example policy.' }]] }] });
  const terms = await archiveLegalDocumentVersion(db, { kind: 'terms', version: '1', snapshot: snapshot('Terms') });
  const privacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '1', snapshot: snapshot('Privacy') });
  const nextTerms = await archiveLegalDocumentVersion(db, { kind: 'terms', version: '2', snapshot: snapshot('New Terms') });
  const status = (expected: number) => (error: unknown) =>
    error instanceof Error && 'status' in error && error.status === expected;
  assert.deepEqual(await service.read(superAdmin), { enabled: false });
  await assert.rejects(service.read(billing), status(403));
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true, termsDocumentId: terms, privacyDocumentId: privacy });
  async function schedule() {
    return scheduleLegalChange(db, {
      termsDocumentId: nextTerms, privacyDocumentId: privacy, expectedCurrent: { termsDocumentId: terms, privacyDocumentId: privacy },
      effectiveAt: new Date(Date.now() + 31 * 86400_000), mode: 'normal', reason: 'Fictional update', approvedBy: superAdmin.userId,
    });
  }
  const first = await schedule();
  const input = {
    changeId: first.id, termsDocumentId: nextTerms, privacyDocumentId: privacy,
    publicOrigin: 'https://salesmora.ai', attested: true,
  } as const;
  await assert.rejects(service.start(billing, input), status(403));
  await assert.rejects(service.start(superAdmin, { ...input, attested: false }), status(400));
  await assert.rejects(service.start(superAdmin, { ...input, publicOrigin: 'https://other.example.test' }), status(409));
  await assert.rejects(service.start(superAdmin, { ...input, termsDocumentId: terms }), status(409));
  const revokedChallenge = await service.start(revokedReviewer, input);
  await service.verifyFactor(revokedReviewer, revokedChallenge.token, { method: 'totp', code: totp() });
  await db.withSchema('admin').table('staffRoleAssignments').where({ userId: revokedReviewer.userId }).update({ revokedAt: new Date() });
  await assert.rejects(service.commit(revokedReviewer, revokedChallenge.token), status(403));
  const firstChallenge = await service.start(cancelledReviewer, input);
  await assert.rejects(service.commit(cancelledReviewer, firstChallenge.token), status(409));
  await service.verifyFactor(cancelledReviewer, firstChallenge.token, { method: 'totp', code: totp() });
  await db('legalDocumentChanges').where({ id: first.id }).update({ status: 'cancelled' });
  await assert.rejects(service.commit(cancelledReviewer, firstChallenge.token), status(409));
  assert.equal(await db.withSchema('admin').table('auditEvents').where({ action: 'legal.publication.confirmed', targetId: first.id }).first(), undefined);
  assert.equal(await db('legalPublicationConfirmations').where({ changeId: first.id }).first(), undefined);

  const second = await schedule();
  const currentInput = { ...input, changeId: second.id };
  const verification = await service.start(superAdmin, currentInput);
  const correctCode = totp();
  await assert.rejects(service.verifyFactor(superAdmin, verification.token, {
    method: 'totp', code: correctCode === '000000' ? '000001' : '000000',
  }), status(422));
  await service.verifyFactor(superAdmin, verification.token, { method: 'totp', code: correctCode });
  const challengeId = invitationTokenHash(verification.token);
  await assert.rejects(admin.raw('SELECT public.confirm_legal_publication(?, ?)', [challengeId, randomUUID()]));
  await assert.rejects(admin.raw('SELECT public.cancel_legal_change(?, ?)', [challengeId, randomUUID()]));
  process.env.ADMIN_LEGAL_PUBLIC_ORIGIN = 'https://other.example.test';
  await assert.rejects(service.commit(superAdmin, verification.token), status(409));
  process.env.ADMIN_LEGAL_PUBLIC_ORIGIN = 'https://salesmora.ai';
  const result = await service.commit(superAdmin, verification.token);
  assert.ok(Number.isFinite(Date.parse(result.confirmedAt)));
  const confirmation = await db('legalPublicationConfirmations').where({ changeId: second.id, origin: input.publicOrigin }).first();
  const event = await db.withSchema('admin').table('auditEvents').where({ id: confirmation.auditEventId }).first();
  assert.equal(event.staffUserId, superAdmin.userId);
  assert.equal(event.action, 'legal.publication.confirmed');
  assert.deepEqual(event.after, {
    challengeId, publicOrigin: input.publicOrigin, termsDocumentId: nextTerms, privacyDocumentId: privacy,
  });
  await assert.rejects(service.commit(superAdmin, verification.token), status(409));
  const duplicateChallenge = await service.start(duplicateReviewer, currentInput);
  await service.verifyFactor(duplicateReviewer, duplicateChallenge.token, { method: 'totp', code: totp() });
  await assert.rejects(service.commit(duplicateReviewer, duplicateChallenge.token));
  assert.equal(Number((await db.withSchema('admin').table('auditEvents')
    .where({ action: 'legal.publication.confirmed', targetId: second.id }).count<{ count: string }[]>('* as count'))[0].count), 1);
  assert.equal((await db.withSchema('admin').table('staffActionChallenges')
    .where({ id: invitationTokenHash(duplicateChallenge.token) }).first()).consumedAt, null);
  await assert.rejects(admin('legalPublicationConfirmations').select('*'));
  await applyRuntimeGrants(db);
  for (const [role, allowed] of [['salesmora_admin_app', true], ['salesmora_web', false], ['salesmora_worker', false]] as const) {
    const { rows: [{ granted }] } = await db.raw<{ rows: { granted: boolean }[] }>(
      'SELECT has_function_privilege(?, ?, ?) AS granted', [role, 'public.confirm_legal_publication(text,text)', 'EXECUTE'],
    );
    assert.equal(granted, allowed, role);
  }
  assert.equal((await admin.raw<{ rows: { id: string }[] }>(
    'SELECT * FROM public.legal_public_change(?::uuid)', [second.id],
  )).rows[0].id, second.id);
  const cancellation = { changeId: second.id, reason: 'Replace the proposed version' };
  await assert.rejects(service.startCancellation(billing, cancellation), status(403));
  assert.equal((await db.withSchema('admin').table('auditEvents')
    .where({ action: 'legal.change.access_denied', targetId: 'cancel', staffUserId: billing.userId }).first()).after.requestedAction, 'cancel');
  await assert.rejects(service.startCancellation(cancellationReviewer, { ...cancellation, reason: ' ' }), status(400));
  const cancelVerification = await service.startCancellation(cancellationReviewer, cancellation);
  await assert.rejects(service.commitCancellation(billing, cancelVerification.token), status(403));
  await assert.rejects(service.commitCancellation(cancellationReviewer, cancelVerification.token), status(409));
  await assert.rejects(service.verifyFactor(superAdmin, cancelVerification.token, { method: 'totp', code: totp() }), status(409));
  await service.verifyFactor(cancellationReviewer, cancelVerification.token, { method: 'totp', code: totp() });
  await assert.rejects(service.commit(cancellationReviewer, cancelVerification.token), status(409));
  const cancelChallengeId = invitationTokenHash(cancelVerification.token);
  await assert.rejects(admin.raw('SELECT public.cancel_legal_change(?, ?)', [cancelChallengeId, randomUUID()]));
  assert.deepEqual(await service.commitCancellation(cancellationReviewer, cancelVerification.token), { cancelled: true });
  const cancelEvent = await db.withSchema('admin').table('auditEvents')
    .where({ action: 'legal.change.cancelled', targetId: second.id }).first();
  assert.equal(cancelEvent.staffUserId, cancellationReviewer.userId);
  assert.equal(cancelEvent.reason, cancellation.reason);
  assert.deepEqual(cancelEvent.after, { challengeId: cancelChallengeId });
  assert.equal((await db('legalDocumentChanges').where({ id: second.id }).first()).status, 'cancelled');
  assert.equal((await admin.raw<{ rows: { status: string }[] }>(
    'SELECT * FROM public.legal_public_change(?::uuid)', [second.id],
  )).rows[0].status, 'cancelled');
  await assert.rejects(service.commitCancellation(cancellationReviewer, cancelVerification.token), status(409));
  const third = await schedule();
  const stale = await service.startCancellation(staleCancellationReviewer, { ...cancellation, changeId: third.id });
  await service.verifyFactor(staleCancellationReviewer, stale.token, { method: 'totp', code: totp() });
  await db('legalDocumentChanges').where({ id: third.id }).update({ status: 'cancelled' });
  await assert.rejects(service.commitCancellation(staleCancellationReviewer, stale.token), status(409));
  assert.equal(await db.withSchema('admin').table('auditEvents').where({ action: 'legal.change.cancelled', targetId: third.id }).first(), undefined);
  for (const [role, allowed] of [['salesmora_admin_app', true], ['salesmora_web', false], ['salesmora_worker', false]] as const) {
    const { rows: [{ granted }] } = await db.raw<{ rows: { granted: boolean }[] }>(
      'SELECT has_function_privilege(?, ?, ?) AS granted', [role, 'public.cancel_legal_change(text,text)', 'EXECUTE'],
    );
    assert.equal(granted, allowed, role);
  }
  const recipient = randomUUID();
  await db('users').insert({ id: recipient, name: 'Fictional recipient', email: 'recipient@example.test',
    emailVerified: true, createdAt: new Date(), updatedAt: new Date(), termsVersion: '1', termsAcceptedAt: new Date(),
    signupTermsDocumentId: terms, signupPrivacyDocumentId: privacy });
  const draft = {
    termsDocumentId: nextTerms, privacyDocumentId: privacy, expectedCurrent: { termsDocumentId: terms, privacyDocumentId: privacy },
    effectiveAt: new Date(Date.now() + 31 * 86400_000).toISOString(), mode: 'normal', reason: 'Fictional schedule',
  } as const;
  await assert.rejects(service.startSchedule(billing, draft), status(403));
  await assert.rejects(service.startSchedule(scheduleReviewer, { ...draft, urgentBasis: 'legal' }), status(400));
  const shortNotice = await service.startSchedule(shortNoticeReviewer, { ...draft, effectiveAt: new Date(Date.now() + 86400_000).toISOString() });
  await service.verifyFactor(shortNoticeReviewer, shortNotice.token, { method: 'totp', code: totp() });
  await assert.rejects(service.commitSchedule(shortNoticeReviewer, shortNotice.token));
  assert.equal(await db.withSchema('admin').table('auditEvents').where({ action: 'legal.change.scheduled', staffUserId: shortNoticeReviewer.userId }).first(), undefined);
  const staleSchedule = await service.startSchedule(staleScheduleReviewer, { ...draft, expectedCurrent: { termsDocumentId: nextTerms, privacyDocumentId: privacy } });
  await service.verifyFactor(staleScheduleReviewer, staleSchedule.token, { method: 'totp', code: totp() });
  await assert.rejects(service.commitSchedule(staleScheduleReviewer, staleSchedule.token));
  assert.equal(await db.withSchema('admin').table('auditEvents').where({ action: 'legal.change.scheduled', staffUserId: staleScheduleReviewer.userId }).first(), undefined);
  const scheduling = await service.startSchedule(scheduleReviewer, draft);
  await assert.rejects(service.commitSchedule(scheduleReviewer, scheduling.token), status(409));
  await service.verifyFactor(scheduleReviewer, scheduling.token, { method: 'totp', code: totp() });
  await assert.rejects(service.commitCancellation(scheduleReviewer, scheduling.token), status(409));
  const schedulingChallenge = invitationTokenHash(scheduling.token);
  await assert.rejects(admin.raw('SELECT public.schedule_legal_change(?, ?)', [schedulingChallenge, randomUUID()]));
  const scheduled = await service.commitSchedule(scheduleReviewer, scheduling.token);
  const model = await service.read(superAdmin);
  assert.equal(model.enabled, true);
  if (!model.enabled) throw Error('Expected enabled legal gate');
  assert.equal(model.current.terms.id, terms);
  assert.equal(model.upcoming?.id, scheduled.changeId);
  assert.equal(model.upcoming?.held, true);
  assert.equal(model.upcoming?.retryPending, 1);
  assert.equal((await service.readDocument(superAdmin, nextTerms)).snapshot.title, 'New Terms');
  await assert.rejects(service.readDocument(billing, nextTerms), status(403));
  assert.equal((await db('legalDocumentChanges').where({ id: scheduled.changeId }).first()).approvedBy, scheduleReviewer.userId);
  assert.ok(await db('legalChangePublications').where({ changeId: scheduled.changeId }).first());
  assert.ok(await db('legalChangeRecipients').where({ changeId: scheduled.changeId, userId: recipient }).first());
  const schedulingEvent = await db.withSchema('admin').table('auditEvents')
    .where({ action: 'legal.change.scheduled', targetId: scheduled.changeId }).first();
  assert.equal(schedulingEvent.staffUserId, scheduleReviewer.userId);
  assert.equal(schedulingEvent.reason, draft.reason);
  assert.equal(schedulingEvent.after.challengeId, schedulingChallenge);
  await assert.rejects(service.commitSchedule(scheduleReviewer, scheduling.token), status(409));
  const lateRecipient = randomUUID();
  await db('users').insert({ id: lateRecipient, name: 'Fictional later recipient', email: 'later@example.test',
    emailVerified: true, createdAt: new Date(), updatedAt: new Date(), termsVersion: '1', termsAcceptedAt: new Date(),
    signupTermsDocumentId: terms, signupPrivacyDocumentId: privacy });
  assert.equal(await db('legalChangeRecipients').where({ changeId: scheduled.changeId, userId: lateRecipient }).first(), undefined);
  const notice = await db('legalChangeRecipients').where({ changeId: scheduled.changeId, userId: recipient }).first();
  await db('legalChangeRecipients').where({ deliveryId: notice.deliveryId })
    .update({ deliveryStatus: 'needs_attention', deliveryIssue: 'invalid_email' });
  await assert.rejects(service.reviewCorrection(billing, notice.deliveryId), status(403));
  const review = await service.reviewCorrection(correctionReviewer, notice.deliveryId);
  const correction = { ...review, reason: 'Reviewed the failed notice', duplicateRiskAcknowledged: true } as const;
  await assert.rejects(service.startCorrection(correctionReviewer, { ...correction, duplicateRiskAcknowledged: false }), status(400));
  await assert.rejects(service.startCorrection(correctionReviewer, { ...correction, currentEmail: 'other@example.test' }), status(409));
  const staleCorrection = await service.startCorrection(staleCorrectionReviewer, correction);
  await service.verifyFactor(staleCorrectionReviewer, staleCorrection.token, { method: 'totp', code: totp() });
  await db('users').where({ id: recipient }).update({ email: 'changed@example.test' });
  await assert.rejects(service.commitCorrection(staleCorrectionReviewer, staleCorrection.token));
  assert.equal(await db.withSchema('admin').table('auditEvents')
    .where({ action: 'legal.notice.corrected', staffUserId: staleCorrectionReviewer.userId }).first(), undefined);
  const freshReview = await service.reviewCorrection(correctionReviewer, notice.deliveryId);
  const verificationCorrection = await service.startCorrection(correctionReviewer, { ...correction, ...freshReview });
  await assert.rejects(service.commitCorrection(correctionReviewer, verificationCorrection.token), status(409));
  await service.verifyFactor(correctionReviewer, verificationCorrection.token, { method: 'totp', code: totp() });
  await assert.rejects(service.commitSchedule(correctionReviewer, verificationCorrection.token), status(409));
  const correctionChallenge = invitationTokenHash(verificationCorrection.token);
  await assert.rejects(admin.raw('SELECT public.correct_legal_notice(?, ?)', [correctionChallenge, randomUUID()]));
  const corrected = await service.commitCorrection(correctionReviewer, verificationCorrection.token);
  const correctedNotice = await db('legalChangeRecipients').where({ changeId: scheduled.changeId, userId: recipient }).first();
  assert.equal(correctedNotice.deliveryId, corrected.newDeliveryId);
  assert.equal(correctedNotice.deliveryStatus, 'pending');
  const correctionRecord = await db('legalNoticeCorrections').where({ previousDeliveryId: notice.deliveryId }).first();
  assert.equal(correctionRecord.actorId, correctionReviewer.userId);
  assert.equal(correctionRecord.reason, correction.reason);
  assert.equal(correctionRecord.previousIssue, 'invalid_email');
  assert.ok(await db.withSchema('admin').table('auditEvents').where({
    action: 'legal.notice.corrected', targetId: notice.deliveryId, staffUserId: correctionReviewer.userId,
  }).first());
  await assert.rejects(service.commitCorrection(correctionReviewer, verificationCorrection.token), status(409));
  await assert.rejects(service.reviewCorrection(correctionReviewer, notice.deliveryId), status(409));
  const competing = await service.startSchedule(concurrentScheduleReviewer, draft);
  await service.verifyFactor(concurrentScheduleReviewer, competing.token, { method: 'totp', code: totp() });
  await assert.rejects(service.commitSchedule(concurrentScheduleReviewer, competing.token));
  assert.equal(await db.withSchema('admin').table('auditEvents')
    .where({ action: 'legal.change.scheduled', staffUserId: concurrentScheduleReviewer.userId }).first(), undefined);
  await db('legalDocumentChanges').where({ id: scheduled.changeId }).update({ status: 'cancelled' });
  const urgent = await service.startSchedule(urgentScheduleReviewer, {
    ...draft, mode: 'urgent', urgentBasis: 'security', effectiveAt: new Date(Date.now() + 86400_000).toISOString(),
  });
  await service.verifyFactor(urgentScheduleReviewer, urgent.token, { method: 'totp', code: totp() });
  const urgentResult = await service.commitSchedule(urgentScheduleReviewer, urgent.token);
  assert.equal((await db('legalDocumentChanges').where({ id: urgentResult.changeId }).first()).urgentBasis, 'security');
  await applyRuntimeGrants(db);
  for (const [role, allowed] of [['salesmora_admin_app', true], ['salesmora_web', false], ['salesmora_worker', false]] as const) {
    const { rows: [{ granted }] } = await db.raw<{ rows: { granted: boolean }[] }>(
      'SELECT has_function_privilege(?, ?, ?) AS granted', [role, 'public.schedule_legal_change(text,text)', 'EXECUTE'],
    );
    assert.equal(granted, allowed, role);
  }
  for (const [role, allowed] of [['salesmora_admin_app', true], ['salesmora_web', false], ['salesmora_worker', false]] as const) {
    for (const func of ['public.legal_notice_correction_review(uuid)', 'public.correct_legal_notice(text,text)',
      'public.admin_legal_changes(text)', 'public.admin_legal_document(uuid)']) {
      const { rows: [{ granted }] } = await db.raw<{ rows: { granted: boolean }[] }>(
        'SELECT has_function_privilege(?, ?, ?) AS granted', [role, func, 'EXECUTE'],
      );
      assert.equal(granted, allowed, `${role}: ${func}`);
    }
  }
  await db('legalDocumentChanges').where({ id: urgentResult.changeId }).update({ status: 'cancelled' });
  process.env.ADMIN_LEGAL_CHANGES_ENABLED = 'true';
  const { auth } = await import('./auth');
  const authContext = await auth.$context;
  authPool = (globalThis as typeof globalThis & { salesmoraAdminAuthPool?: { end(): Promise<void> } }).salesmoraAdminAuthPool;
  const runtime = await import('./admin-legal-runtime');
  runtimeDb = runtime.adminLegalDatabase;
  const { GET, POST } = await import('../app/api/admin/legal-changes/route');
  async function apiHeaders(actor: typeof apiScheduleReviewer, origin = process.env.ADMIN_AUTH_URL!) {
    return new Headers({
      'content-type': 'application/json', origin, 'x-admin-access-email': actor.accessEmail,
      cookie: `${authContext.authCookies.sessionToken.name}=${actor.token}.${await makeSignature(actor.token, authContext.secret)}`,
    });
  }
  async function post(actor: typeof apiScheduleReviewer, payload: unknown, origin?: string) {
    return POST(new NextRequest(`${process.env.ADMIN_AUTH_URL}/api/admin/legal-changes`, {
      method: 'POST', headers: await apiHeaders(actor, origin), body: JSON.stringify(payload),
    }));
  }
  const apiRead = await GET(new NextRequest(`${process.env.ADMIN_AUTH_URL}/api/admin/legal-changes`,
    { headers: await apiHeaders(apiScheduleReviewer) }));
  assert.equal(apiRead.status, 200);
  assert.equal(apiRead.headers.get('cache-control'), 'no-store');
  assert.equal((await apiRead.json()).enabled, true);
  assert.equal((await post(apiScheduleReviewer, { operation: 'start-schedule', input: draft }, 'https://other.example.test')).status, 403);
  assert.equal((await post(billing, { operation: 'start-schedule', input: draft })).status, 403);
  const apiStart = await post(apiScheduleReviewer, { operation: 'start-schedule', input: draft });
  assert.equal(apiStart.status, 200);
  const apiChallenge = await apiStart.json() as { token: string };
  assert.equal((await post(apiScheduleReviewer, {
    operation: 'factor', token: apiChallenge.token, method: 'totp', code: totp(),
  })).status, 200);
  const apiCommit = await post(apiScheduleReviewer, { operation: 'commit-schedule', token: apiChallenge.token });
  assert.equal(apiCommit.status, 200);
  const apiScheduled = await apiCommit.json() as { changeId: string };
  const apiNotice = await db('legalChangeRecipients').where({ changeId: apiScheduled.changeId, userId: recipient }).first();
  await db('legalChangeRecipients').where({ deliveryId: apiNotice.deliveryId })
    .update({ deliveryStatus: 'needs_attention', deliveryIssue: 'invalid_email' });
  const apiReview = await post(apiCorrectionReviewer, { operation: 'review-correction', deliveryId: apiNotice.deliveryId });
  assert.equal(apiReview.status, 200);
  const apiCorrection = { ...await apiReview.json(), reason: 'Reviewed the notice', duplicateRiskAcknowledged: true };
  const apiCorrectionStart = await post(apiCorrectionReviewer, { operation: 'start-correction', input: apiCorrection });
  assert.equal(apiCorrectionStart.status, 200);
  const apiCorrectionChallenge = await apiCorrectionStart.json() as { token: string };
  assert.equal((await post(apiCorrectionReviewer, {
    operation: 'factor', token: apiCorrectionChallenge.token, method: 'totp', code: totp(),
  })).status, 200);
  const apiCorrectionCommit = await post(apiCorrectionReviewer, {
    operation: 'commit-correction', token: apiCorrectionChallenge.token,
  });
  assert.equal(apiCorrectionCommit.status, 200);
  const { newDeliveryId } = await apiCorrectionCommit.json() as { newDeliveryId: string };
  assert.equal((await db('legalChangeRecipients').where({ changeId: apiScheduled.changeId, userId: recipient }).first()).deliveryStatus, 'pending');
  await db('legalChangeRecipients').where({ changeId: apiScheduled.changeId, userId: lateRecipient })
    .update({ nextDeliveryAt: db.raw("clock_timestamp() + interval '1 day'") });
  const workerURL = new URL(databaseURL);
  workerURL.username = 'salesmora_worker';
  workerURL.password = process.env.DB_WORKER_PASSWORD;
  worker = createDatabase(workerURL.href);
  const delivered = await processLegalNoticeDeliveries(worker, 'https://salesmora.ai', async message => {
    assert.equal(message.to, 'changed@example.test');
    assert.equal(message.idempotencyKey, `legal-change-${newDeliveryId}`);
    return { providerMessageId: 'fictional-corrected-receipt' };
  }, 1);
  assert.equal(delivered.accepted, 1);
  assert.equal((await db('legalChangeRecipients').where({ deliveryId: newDeliveryId }).first()).deliveryStatus, 'accepted');
  const pendingCancellation = await db('legalChangeRecipients')
    .where({ changeId: apiScheduled.changeId, userId: lateRecipient }).first();
  await db('legalChangeRecipients').where({ deliveryId: pendingCancellation.deliveryId })
    .update({ deliveryStatus: 'needs_attention', deliveryIssue: 'invalid_email' });
  const cancellationReview = await service.reviewCorrection(cancelledCorrectionReviewer, pendingCancellation.deliveryId);
  const cancellationChallenge = await service.startCorrection(cancelledCorrectionReviewer, {
    ...cancellationReview, reason: 'Reviewed the notice', duplicateRiskAcknowledged: true,
  });
  await service.verifyFactor(cancelledCorrectionReviewer, cancellationChallenge.token, { method: 'totp', code: totp() });
  await db('legalDocumentChanges').where({ id: apiScheduled.changeId }).update({ status: 'cancelled' });
  await assert.rejects(service.commitCorrection(cancelledCorrectionReviewer, cancellationChallenge.token));
  assert.equal(await db.withSchema('admin').table('auditEvents')
    .where({ action: 'legal.notice.corrected', staffUserId: cancelledCorrectionReviewer.userId }).first(), undefined);
  const urgentActivated = randomUUID();
  await db('legalDocumentChanges').insert({
    id: urgentActivated, termsDocumentId: nextTerms, privacyDocumentId: privacy,
    previousTermsDocumentId: terms, previousPrivacyDocumentId: privacy,
    announcedAt: db.raw("clock_timestamp() - interval '2 days'"),
    effectiveAt: db.raw("clock_timestamp() - interval '1 day'"),
    mode: 'urgent', urgentBasis: 'security', reason: 'Fictional urgent update', approvedBy: superAdmin.userId,
  });
  await db('legalChangePublications').insert({ changeId: urgentActivated });
  await db('legalChangeRecipients').insert({ changeId: urgentActivated, userId: recipient,
    deliveryStatus: 'needs_attention', deliveryIssue: 'invalid_email' });
  await db.transaction(async trx => {
    await trx('legalGateSettings').where({ id: 1 }).update({ termsDocumentId: nextTerms });
    await trx('legalDocumentChanges').where({ id: urgentActivated }).update({ status: 'activated' });
  });
  const urgentNotice = await db('legalChangeRecipients').where({ changeId: urgentActivated, userId: recipient }).first();
  const urgentReview = await service.reviewCorrection(urgentCorrectionReviewer, urgentNotice.deliveryId);
  const urgentRetry = await service.startCorrection(urgentCorrectionReviewer, {
    ...urgentReview, reason: 'Reviewed the urgent notice', duplicateRiskAcknowledged: true,
  });
  await service.verifyFactor(urgentCorrectionReviewer, urgentRetry.token, { method: 'totp', code: totp() });
  await service.commitCorrection(urgentCorrectionReviewer, urgentRetry.token);
  assert.equal((await db('legalChangeRecipients').where({ changeId: urgentActivated, userId: recipient }).first()).deliveryStatus, 'pending');
  process.env.ADMIN_LEGAL_CHANGES_ENABLED = 'false';
  assert.equal((await GET(new NextRequest(`${process.env.ADMIN_AUTH_URL}/api/admin/legal-changes`,
    { headers: await apiHeaders(apiScheduleReviewer) }))).status, 404);
  const browserEmail = `fictional-${randomUUID()}@karpukcreative.com`;
  await db.withSchema('admin').table('staffUsers').where({ id: browserReviewer.userId }).update({ email: browserEmail });
  const listener = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const address = listener.address();
  if (!address || typeof address === 'string') throw Error('Could not allocate a local browser test port.');
  const port = address.port;
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  const browserOrigin = `http://127.0.0.1:${port}`;
  const adminDirectory = fileURLToPath(new URL('../..', import.meta.url));
  const nextBinary = fileURLToPath(new URL('../../node_modules/next/dist/bin/next', import.meta.url));
  nextEnvBefore = readFileSync(nextEnvFile, 'utf8');
  browserServer = spawn(process.execPath, [nextBinary, 'dev', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: adminDirectory, env: { ...process.env, NODE_ENV: 'development', ADMIN_AUTH_URL: browserOrigin,
      ADMIN_ACCESS_DEV_EMAIL: browserEmail, ADMIN_WEBAUTHN_RP_ID: '127.0.0.1',
      ADMIN_LEGAL_CHANGES_ENABLED: 'true', NEXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  browserServer.stdout?.resume();
  browserServer.stderr?.resume();
  let ready = false;
  for (let attempt = 0; attempt < 120 && !ready; attempt++) {
    if (browserServer.exitCode !== null) throw Error('The isolated Admin browser server exited during startup.');
    try { ready = (await fetch(`${browserOrigin}/api/health`)).ok; } catch { /* Server is starting. */ }
    if (!ready) await delay(500);
  }
  if (!ready) throw Error('The isolated Admin browser server did not become ready.');
  const require = createRequire(new URL('../../../web/package.json', import.meta.url));
  const { chromium } = require('@playwright/test');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    await context.addCookies([{
      name: authContext.authCookies.sessionToken.name,
      value: `${browserReviewer.token}.${await makeSignature(browserReviewer.token, authContext.secret)}`,
      url: browserOrigin,
    }]);
    const page = await context.newPage();
    await page.goto(`${browserOrigin}/legal-changes`);
    await page.getByRole('button', { name: 'Schedule a change' }).click();
    await page.getByLabel('Terms version').selectOption(terms);
    await page.getByLabel('Effective date and time (UTC)').fill('2099-01-15T12:00');
    await page.getByLabel('Reason for this change').fill('Browser rehearsal policy update');
    const popupPromise = context.waitForEvent('page');
    await page.getByRole('link', { name: /Review selected Terms/ }).click();
    const preview = await popupPromise;
    await preview.waitForLoadState('domcontentloaded');
    assert.equal(await preview.getByRole('heading', { name: 'Terms', exact: true }).count(), 1);
    await preview.close();
    await page.getByRole('button', { name: 'Review change' }).click();
    await page.getByRole('button', { name: 'Continue to verification' }).click();
    function browserTotp(step: number) {
      const counter = Buffer.alloc(8);
      counter.writeBigUInt64BE(BigInt(step));
      const digest = createHmac('sha1', Buffer.from(secret)).update(counter).digest();
      const offset = digest[digest.length - 1] & 15;
      return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
    }
    await page.getByLabel('Six-digit authenticator code').fill(browserTotp(Math.floor(Date.now() / 30_000) - 1));
    await page.getByRole('button', { name: 'Verify and save' }).click();
    await page.getByText('The legal change was scheduled.').waitFor();
    const browserChange = await db('legalDocumentChanges').where({ status: 'scheduled' }).first();
    assert.equal(browserChange.termsDocumentId, terms);
    const browserNotice = await db('legalChangeRecipients').where({ changeId: browserChange.id, userId: recipient }).first();
    await db('legalChangeRecipients').where({ deliveryId: browserNotice.deliveryId })
      .update({ deliveryStatus: 'needs_attention', deliveryIssue: 'invalid_email' });
    await page.getByLabel('Delivery ID').fill(browserNotice.deliveryId);
    await page.getByRole('button', { name: 'Review notice' }).click();
    await page.getByText('Current account email: changed@example.test').waitFor();
    await page.getByLabel('Reason for retry').fill('Browser rehearsal notice retry');
    await page.getByLabel(/I reviewed the notice and accept/).check();
    await page.getByRole('button', { name: 'Continue to verification' }).click();
    await page.getByLabel('Six-digit authenticator code').fill(browserTotp(Math.floor(Date.now() / 30_000)));
    await page.getByRole('button', { name: 'Verify and retry' }).click();
    await page.getByText(/The notice was queued for retry/).waitFor();
    assert.equal((await db('legalChangeRecipients').where({ changeId: browserChange.id, userId: recipient }).first()).deliveryStatus, 'pending');
    await context.close();
  } finally { await browser.close(); }
  console.log('Legal staff, authenticated API, notice correction and restricted-grant rehearsal passed.');
} finally {
  if (browserServer && browserServer.exitCode === null && browserServer.signalCode === null) {
    browserServer.kill('SIGTERM');
    await Promise.race([once(browserServer, 'exit'), delay(5000)]);
    if (browserServer.exitCode === null && browserServer.signalCode === null) {
      browserServer.kill('SIGKILL');
      await once(browserServer, 'exit');
    }
  }
  if (nextEnvBefore !== undefined) {
    const generated = nextEnvBefore.replace('import "./.next/types/routes.d.ts";', 'import "./.next/dev/types/routes.d.ts";');
    if (generated !== nextEnvBefore && readFileSync(nextEnvFile, 'utf8') === generated) {
      writeFileSync(nextEnvFile, nextEnvBefore);
    }
  }
  if (runtimeDb) await runtimeDb.destroy();
  if (authPool) await authPool.end();
  if (worker) await worker.destroy();
  if (admin) await admin.destroy();
  if (cleanupDb) await cleanupDb.destroy();
  if (created) await owner.raw('DROP DATABASE ??', [name]);
  await owner.destroy();
}
