import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './database';
import { provisionBackupRole } from './backup-role-provision';

const envFile = fileURLToPath(new URL('../../../.env.local', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const connection = process.env.TEST_DATABASE_URL ?? '';
const url = new URL(connection);
if (
  !['localhost', '127.0.0.1'].includes(url.hostname) ||
  !url.pathname.endsWith('_test') ||
  connection === process.env.DATABASE_URL || url.search || url.hash
) throw new Error('Use an isolated local test database.');

const suffix = randomBytes(8).toString('hex');
const database = `backup_provision_${suffix}_test`;
const role = `backup_provision_${suffix}`;
const failureRole = `backup_provision_${randomBytes(8).toString('hex')}`;
const creator = `backup_creator_${suffix}`;
const password = `${randomBytes(24).toString('hex')}'\\?`;
const creatorPassword = randomBytes(32).toString('hex');
const control = createDatabase(connection);
let owner: ReturnType<typeof createDatabase> | undefined;
let backup: ReturnType<typeof createDatabase> | undefined;
let createdDatabase = false;
let createdRole = false;
let createdCreator = false;
let attemptedFailureRole = false;

try {
  const collisions = await control.raw<{ rows: { rolname: string }[] }>(
    'SELECT rolname FROM pg_roles WHERE rolname IN (?, ?, ?)', [role, failureRole, creator],
  );
  assert.deepEqual(collisions.rows, [], 'test roles must not already exist');
  await control.raw('CREATE DATABASE ??', [database]);
  createdDatabase = true;
  url.pathname = `/${database}`;
  owner = createDatabase(url.toString());
  await owner.raw('CREATE TABLE public.backup_fixture (value text)');
  await owner.raw("INSERT INTO public.backup_fixture VALUES ('fixture')");
  const config = {
    BACKUP_PROVISION_ENV: 'local-test',
    BACKUP_PROVISION_DATABASE_URL: url.toString(),
    BACKUP_PROVISION_ROLE: role,
    BACKUP_PROVISION_PASSWORD: password,
    DATABASE_URL: process.env.DATABASE_URL,
  };
  await provisionBackupRole(config);
  createdRole = true;
  const backupUrl = new URL(url);
  backupUrl.username = role;
  backupUrl.password = password;
  backup = createDatabase(backupUrl.toString());
  assert.equal((await backup('backup_fixture').first('value')).value, 'fixture');
  await assert.rejects(backup('backup_fixture').insert({ value: 'denied' }), { code: '42501' });
  const facts = await control.raw<{ rows: {
    login: boolean; inherits: boolean; elevated: boolean; read: boolean;
  }[] }>(`
    SELECT rolcanlogin AS login, rolinherit AS inherits,
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS elevated,
      pg_has_role(oid, 'pg_read_all_data', 'MEMBER') AS read
    FROM pg_roles WHERE rolname = ?
  `, [role]);
  assert.deepEqual(facts.rows, [{ login: true, inherits: true, elevated: false, read: true }]);
  await assert.rejects(provisionBackupRole(config), /already exists; no changes made/);
  assert.equal((await backup('backup_fixture').first('value')).value, 'fixture');

  await control.raw(
    `CREATE ROLE ?? LOGIN CREATEROLE NOSUPERUSER NOCREATEDB NOREPLICATION NOBYPASSRLS PASSWORD '${creatorPassword}'`,
    [creator],
  );
  createdCreator = true;
  const creatorUrl = new URL(url);
  creatorUrl.username = creator;
  creatorUrl.password = creatorPassword;
  attemptedFailureRole = true;
  await assert.rejects(provisionBackupRole({
    ...config, BACKUP_PROVISION_DATABASE_URL: creatorUrl.toString(), BACKUP_PROVISION_ROLE: failureRole,
  }), (error: Error) => {
    assert.match(error.message, /failed while granting read access/);
    assert(!error.message.includes(password));
    assert(!error.message.includes(creatorPassword));
    return true;
  });
  const remaining = await control.raw<{ rows: { exists: boolean }[] }>(
    'SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ?) AS exists', [failureRole],
  );
  assert.equal(remaining.rows[0].exists, false, 'failed grant must roll back role creation');
  console.log('PASS local backup role provisioning, duplicate protection and atomic rollback');
} finally {
  await backup?.destroy();
  await owner?.destroy();
  if (createdDatabase) await control.raw('DROP DATABASE ??', [database]);
  if (createdRole) await control.raw('DROP ROLE ??', [role]);
  if (attemptedFailureRole) await control.raw('DROP ROLE IF EXISTS ??', [failureRole]);
  if (createdCreator) await control.raw('DROP ROLE ??', [creator]);
  await control.destroy();
}
