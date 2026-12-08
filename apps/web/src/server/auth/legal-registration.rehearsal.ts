import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '@salesmora/data/database';
import { createAuthTables } from '../../../../../packages/data/src/baseline/auth';
import { up as evidenceUp } from '../../../../../packages/data/src/baseline-migrations/202612060001_legal_evidence';
import { up as gateUp } from '../../../../../packages/data/src/baseline-migrations/202612060002_legal_acceptance_gate';
import { up as registrationUp } from '../../../../../packages/data/src/baseline-migrations/202612070001_legal_registration';
import { archiveLegalDocumentVersion } from '@salesmora/data/legal-evidence';

const env = fileURLToPath(new URL('../../../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL ||
    !new URL(connection).pathname.endsWith('_test') ||
    !['localhost', '127.0.0.1'].includes(new URL(connection).hostname)) {
  throw Error('A separate local TEST_DATABASE_URL ending in _test is required.');
}

const name = `legal_signup_${randomUUID().replaceAll('-', '')}_test`;
const url = new URL(connection);
url.pathname = `/${name}`;
const owner = createDatabase(connection);
const db = createDatabase(url.toString());
let created = false;
let racingSignup: Promise<Response> | undefined;
try {
  await owner.raw('CREATE DATABASE ??', [name]);
  created = true;
  await createAuthTables(db);
  await db.transaction(evidenceUp);
  await db.transaction(gateUp);
  await db.transaction(registrationUp);

  process.env.DATABASE_URL = url.toString();
  process.env.BETTER_AUTH_URL = 'http://127.0.0.1:3000';
  process.env.BETTER_AUTH_SECRET = 'local-rehearsal-secret-not-for-deployment';
  process.env.TERMS_VERSION = 'legacy';
  process.env.EMAIL_PROVIDER = 'disabled-for-rehearsal';
  const { auth } = await import('./auth');

  async function signup(email: string, extra: Record<string, unknown> = {}) {
    await db('rateLimits').delete();
    return auth.handler(new Request('http://127.0.0.1:3000/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:3000' },
      body: JSON.stringify({ name: 'Test User', email, password: 'test-password-123', termsAccepted: true, ...extra }),
    }));
  }

  const legacy = await signup('legacy@example.test');
  assert.equal(legacy.status, 200);
  assert.equal((await db('legalAcceptanceEvents').where({ email: 'legacy@example.test' }).first()).source, 'legacy_registration');

  const snapshot = { title: 'Terms', contentsLabel: 'Contents', documentLabel: 'Terms',
    metadata: 'Version 1', notice: null, sections: [{ id: 'one', title: 'One', paragraphs: [[{ text: 'Example' }]] }] };
  const terms = await archiveLegalDocumentVersion(db, { kind: 'terms', version: '1', snapshot });
  const privacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '1', snapshot });
  const nextPrivacy = await archiveLegalDocumentVersion(db, { kind: 'privacy', version: '2', snapshot });
  await db('legalGateSettings').where({ id: 1 }).update({ enabled: true, termsDocumentId: terms, privacyDocumentId: privacy });
  const documents = { termsDocumentId: terms, privacyDocumentId: privacy };

  const explicit = await signup('explicit@example.test', { documents });
  assert.equal(explicit.status, 200);
  const user = await db('users').where({ email: 'explicit@example.test' }).first();
  const event = await db('legalAcceptanceEvents').where({ userId: user.id }).first();
  assert.equal(user.signupTermsDocumentId, terms);
  assert.equal(user.signupPrivacyDocumentId, privacy);
  assert.equal(user.termsVersion, '1');
  assert.equal(event.source, 'explicit');
  assert.equal(event.termsDocumentId, terms);
  assert.equal(event.privacyDocumentId, privacy);
  const body = await explicit.json();
  assert.equal(body.user.signupTermsDocumentId, undefined);
  assert.equal(body.user.signupPrivacyDocumentId, undefined);
  const cookie = explicit.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  const update = await auth.handler(new Request('http://127.0.0.1:3000/api/auth/update-user', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:3000', cookie },
    body: JSON.stringify({ signupPrivacyDocumentId: nextPrivacy }),
  }));
  assert.ok(update.status >= 400);
  assert.equal((await db('users').where({ id: user.id }).first()).signupPrivacyDocumentId, privacy);

  for (const [email, extra] of [
    ['missing@example.test', {}],
    ['partial@example.test', { documents: { termsDocumentId: terms } }],
    ['stale@example.test', { documents: { termsDocumentId: terms, privacyDocumentId: nextPrivacy } }],
    ['unaccepted@example.test', { documents, termsAccepted: false }],
    ['forged@example.test', { signupTermsDocumentId: terms, signupPrivacyDocumentId: privacy }],
  ] as const) {
    const response = await signup(email, extra);
    assert.ok(response.status >= 400, `${email} unexpectedly succeeded`);
    assert.equal(await db('users').where({ email }).first(), undefined);
    assert.equal(await db('legalAcceptanceEvents').where({ email }).first(), undefined);
  }

  await db.raw(`CREATE FUNCTION fail_test_account() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Test account failure'; END $$`);
  await db.raw('CREATE TRIGGER fail_test_account BEFORE INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION fail_test_account()');
  const failed = await signup('rollback@example.test', { documents });
  assert.ok(failed.status >= 400);
  assert.equal(await db('users').where({ email: 'rollback@example.test' }).first(), undefined);
  assert.equal(await db('legalAcceptanceEvents').where({ email: 'rollback@example.test' }).first(), undefined);
  await db.raw('DROP TRIGGER fail_test_account ON accounts');

  await db.transaction(async trx => {
    await trx('legalGateSettings').where({ id: 1 }).update({ privacyDocumentId: nextPrivacy });
    racingSignup = signup('race@example.test', { documents });
    let blocked = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const { rows } = await db.raw(`SELECT 1 FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`);
      if (rows.length) { blocked = true; break; }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(blocked, 'Signup did not reach the locked document configuration');
  });
  assert.ok(racingSignup);
  assert.ok((await racingSignup).status >= 400);
  assert.equal(await db('users').where({ email: 'race@example.test' }).first(), undefined);
  assert.equal(await db('legalAcceptanceEvents').where({ email: 'race@example.test' }).first(), undefined);
  console.log('Better Auth legal registration rehearsal passed.');
} finally {
  await racingSignup;
  const globalAuth = globalThis as typeof globalThis & {
    salesmoraAuthPool?: ReturnType<typeof import('@salesmora/data').createAuthPool>;
  };
  await globalAuth.salesmoraAuthPool?.end();
  await db.destroy();
  if (created) await owner.raw('DROP DATABASE ??', [name]);
  await owner.destroy();
}
