import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './database';
import { migrateFreshBaseline } from './baseline-runner';
import { applyRuntimeGrants } from './runtime-roles';
import { archiveLegalDocumentVersion } from './legal-evidence';

const env = fileURLToPath(new URL('../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL || !new URL(connection).pathname.endsWith('_test') ||
  !['localhost', '127.0.0.1'].includes(new URL(connection).hostname) || !process.env.DB_WORKER_PASSWORD) {
  throw Error('A separate local test database and worker runtime credentials are required.');
}
const name = `legal_activation_${randomUUID().replaceAll('-', '')}_test`;
const url = new URL(connection);
url.pathname = `/${name}`;
const workerURL = new URL(url);
workerURL.username = 'salesmora_worker';
workerURL.password = process.env.DB_WORKER_PASSWORD;
const owner = createDatabase(connection);
let db: ReturnType<typeof createDatabase> | undefined;
let worker: ReturnType<typeof createDatabase> | undefined;
let created = false;
try {
  await owner.raw('CREATE DATABASE ??', [name]);
  created = true;
  db = createDatabase(url.href);
  await migrateFreshBaseline(db);
  await applyRuntimeGrants(db);
  worker = createDatabase(workerURL.href);
  const activate = async (origin: string) => {
    const { rows: [{ id }] } = await worker!.raw<{ rows: { id: string | null }[] }>(
      'SELECT public.activate_due_legal_change(?) AS id', [origin],
    );
    return id;
  };
  for (const [role, allowed] of [['salesmora_worker', true], ['salesmora_web', false], ['salesmora_admin_app', false]] as const) {
    const privilege: { rows: { granted: boolean }[] } = await db.raw<{ rows: { granted: boolean }[] }>(
      'SELECT has_function_privilege(?, ?, ?) AS granted', [role, 'public.activate_due_legal_change(text)', 'EXECUTE'],
    );
    assert.equal(privilege.rows[0].granted, allowed, role);
  }
  const snapshot = (title: string) => ({ title, contentsLabel: 'Contents', documentLabel: title, metadata: 'Version 1',
    notice: null, sections: [{ id: 'one', title: 'Example', paragraphs: [[{ text: 'Example policy.' }]] }] });
  const terms = await archiveLegalDocumentVersion(db, { kind: 'terms', version: '1', snapshot: snapshot('Terms') });
  const nextTerms = await archiveLegalDocumentVersion(db, { kind: 'terms', version: '2', snapshot: snapshot('New Terms') });
  const privacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '1', snapshot: snapshot('Privacy') });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true, termsDocumentId: terms, privacyDocumentId: privacy });
  assert.equal(await activate('https://salesmora.ai'), null);
  const future = randomUUID();
  await db('legalDocumentChanges').insert({
    id: future, termsDocumentId: nextTerms, privacyDocumentId: privacy,
    previousTermsDocumentId: terms, previousPrivacyDocumentId: privacy,
    announcedAt: db.raw("clock_timestamp() - interval '1 day'"),
    effectiveAt: db.raw("clock_timestamp() + interval '1 day'"),
    mode: 'urgent', urgentBasis: 'legal', reason: 'Fictional future change', approvedBy: 'fixture-staff',
  });
  await db('legalChangePublications').insert({ changeId: future });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalDocumentChanges').where({ id: future }).update({ status: 'cancelled' });
  assert.equal(await activate('https://salesmora.ai'), null);
  const cancelled = randomUUID();
  await db('legalDocumentChanges').insert({
    id: cancelled, termsDocumentId: nextTerms, privacyDocumentId: privacy,
    previousTermsDocumentId: terms, previousPrivacyDocumentId: privacy,
    announcedAt: db.raw("clock_timestamp() - interval '2 days'"),
    effectiveAt: db.raw("clock_timestamp() - interval '1 day'"),
    mode: 'urgent', urgentBasis: 'legal', reason: 'Fictional cancelled change', approvedBy: 'fixture-staff',
  });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalChangePublications').insert({ changeId: cancelled });
  const cancellation = await db.transaction();
  const activationTransaction = await worker.transaction();
  try {
    await cancellation('legalDocumentChanges').where({ id: cancelled }).update({ status: 'cancelled' });
    const { rows: [{ pid }] } = await activationTransaction.raw<{ rows: { pid: number }[] }>(
      'SELECT pg_backend_pid() AS pid',
    );
    const activation = activationTransaction.raw<{ rows: { id: string | null }[] }>(
      'SELECT public.activate_due_legal_change(?) AS id', ['https://salesmora.ai'],
    ).then(result => result);
    let blocked = false;
    for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
      const state: { rows: { blocked: boolean }[] } = await db.raw<{ rows: { blocked: boolean }[] }>(
        'SELECT cardinality(pg_blocking_pids(?)) > 0 AS blocked', [pid],
      );
      blocked = state.rows[0].blocked;
      if (!blocked) await delay(10);
    }
    assert.equal(blocked, true, 'activation should wait for the in-flight cancellation');
    await cancellation.commit();
    assert.equal((await activation).rows[0].id, null);
    await activationTransaction.commit();
  } catch (error) {
    if (!cancellation.isCompleted()) await cancellation.rollback();
    if (!activationTransaction.isCompleted()) await activationTransaction.rollback();
    throw error;
  }
  const userId = randomUUID();
  await db('users').insert({ id: userId, name: 'Fictional recipient', email: 'recipient@example.test',
    emailVerified: true, createdAt: new Date(), updatedAt: new Date(), termsVersion: '1', termsAcceptedAt: new Date(),
    signupTermsDocumentId: terms, signupPrivacyDocumentId: privacy });
  const changeId = randomUUID();
  await db('legalDocumentChanges').insert({
    id: changeId, termsDocumentId: nextTerms, privacyDocumentId: privacy,
    previousTermsDocumentId: terms, previousPrivacyDocumentId: privacy,
    announcedAt: db.raw("clock_timestamp() - interval '62 days'"),
    effectiveAt: db.raw("clock_timestamp() - interval '31 days'"),
    mode: 'normal', reason: 'Fictional policy change', approvedBy: 'fixture-staff',
  });
  await db('legalChangePublications').insert({ changeId });
  await db('legalChangeRecipients').insert({ changeId, userId });
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: false });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true, termsDocumentId: nextTerms });
  await assert.rejects(activate('https://salesmora.ai'), /Current documents no longer match/);
  await db('legalGateSettings').where({ id: 1 }).update({ termsDocumentId: terms });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalPublicationConfirmations').insert({ changeId, origin: 'https://recent.example.test', confirmedAt: new Date() });
  assert.equal(await activate('https://recent.example.test'), null);
  await db('legalPublicationConfirmations').insert({
    changeId, origin: 'https://salesmora.ai', confirmedAt: db.raw("clock_timestamp() - interval '31 days'"),
  });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalChangeRecipients').where({ changeId, userId }).update({
    deliveryStatus: 'accepted', deliveryAttempts: 1, firstDeliveryAttemptAt: db.raw("clock_timestamp() - interval '31 days'"),
    deliveryEmail: 'recipient@example.test', deliveryMessage: JSON.stringify({ fixture: true }),
    providerAcceptedAt: db.raw("clock_timestamp() - interval '29 days'"), providerMessageId: 'fixture',
  });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalChangeRecipients').where({ changeId, userId }).update({
    providerAcceptedAt: db.raw("clock_timestamp() - interval '720 hours' + interval '5 seconds'"),
  });
  assert.equal(await activate('https://salesmora.ai'), null);
  await db('legalChangeRecipients').where({ changeId, userId }).update({
    providerAcceptedAt: db.raw("clock_timestamp() - interval '720 hours'"),
  });
  assert.equal(await activate('https://other.example.test'), null);
  const activations = await Promise.all([activate('https://salesmora.ai'), activate('https://salesmora.ai')]);
  assert.equal(activations.filter(id => id === changeId).length, 1);
  assert.equal(activations.filter(id => id === null).length, 1);
  assert.equal((await db('legalGateSettings').where({ id: 1 }).first()).termsDocumentId, nextTerms);
  assert.equal(await activate('https://salesmora.ai'), null);
  const urgent = randomUUID();
  await db('legalDocumentChanges').insert({
    id: urgent, termsDocumentId: terms, privacyDocumentId: privacy,
    previousTermsDocumentId: nextTerms, previousPrivacyDocumentId: privacy,
    announcedAt: db.raw("clock_timestamp() - interval '2 days'"),
    effectiveAt: db.raw("clock_timestamp() - interval '1 day'"),
    mode: 'urgent', urgentBasis: 'security', reason: 'Fictional urgent change', approvedBy: 'fixture-staff',
  });
  await db('legalChangePublications').insert({ changeId: urgent });
  await db('legalChangeRecipients').insert({ changeId: urgent, userId });
  assert.equal(await activate('https://salesmora.ai'), urgent);
  assert.equal((await db('legalChangeRecipients').where({ changeId: urgent, userId }).first()).deliveryStatus, 'pending');
  await applyRuntimeGrants(db);
  for (const [role, allowed] of [['salesmora_worker', true], ['salesmora_web', false], ['salesmora_admin_app', false]] as const) {
    const privilege: { rows: { granted: boolean }[] } = await db.raw<{ rows: { granted: boolean }[] }>(
      'SELECT has_function_privilege(?, ?, ?) AS granted', [role, 'public.activate_due_legal_change(text)', 'EXECUTE'],
    );
    assert.equal(privilege.rows[0].granted, allowed, role);
  }
  console.log('Legal activation worker rehearsal passed.');
} finally {
  if (worker) await worker.destroy();
  if (db) await db.destroy();
  if (created) await owner.raw('DROP DATABASE ??', [name]);
  await owner.destroy();
}
