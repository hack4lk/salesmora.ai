import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrateFreshBaseline } from './baseline-runner';
import { createDatabase } from './database';
import { provisionDatabaseRoles } from './db-role-provision';

const name = `salesmora-role-test-${randomBytes(8).toString('hex')}`;
const ownerPassword = randomBytes(24).toString('hex');
const passwords = {
  DB_WEB_PASSWORD: `${randomBytes(24).toString('hex')}'\\?`,
  DB_WORKER_PASSWORD: randomBytes(24).toString('hex'),
  DB_ADMIN_APP_PASSWORD: randomBytes(24).toString('hex'),
};
const roles = ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app'];
let started = false;
let db: ReturnType<typeof createDatabase> | undefined;
let web: ReturnType<typeof createDatabase> | undefined;
let worker: ReturnType<typeof createDatabase> | undefined;
let admin: ReturnType<typeof createDatabase> | undefined;
try {
  execFileSync('docker', [
    'run', '--detach', '--rm', '--name', name,
    '-e', 'POSTGRES_USER=role_test_owner', '-e', 'POSTGRES_DB=role_provision_test',
    '-e', 'POSTGRES_PASSWORD', '-p', '127.0.0.1::5432', 'salesmora-postgres:17-pgvector-0.8.7',
    '-c', 'log_statement=all', '-c', 'log_min_error_statement=error',
  ], { env: { ...process.env, POSTGRES_PASSWORD: ownerPassword }, stdio: 'pipe' });
  started = true;
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      execFileSync('docker', [
        'exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'role_test_owner', '-d', 'role_provision_test',
      ], { stdio: 'pipe' });
      break;
    } catch {
      if (attempt === 59) throw new Error('Isolated PostgreSQL did not become ready');
      await delay(500);
    }
  }
  const mapped = execFileSync('docker', ['port', name, '5432/tcp'], { encoding: 'utf8' }).trim();
  const port = /^127\.0\.0\.1:(\d+)$/.exec(mapped)?.[1];
  if (!port) throw new Error('Unexpected isolated PostgreSQL port');
  const url = new URL(`postgres://role_test_owner@127.0.0.1:${port}/role_provision_test`);
  url.password = ownerPassword;
  db = createDatabase(url.toString());
  await db.raw('CREATE EXTENSION vector');
  await migrateFreshBaseline(db);
  await db.raw('CREATE DATABASE salesmora_production');
  const implicitUrl = new URL(url);
  implicitUrl.pathname = '/';
  const legacy = spawnSync(process.execPath, [
    '--import', 'tsx', fileURLToPath(new URL('./db-roles.ts', import.meta.url)),
  ], {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'production',
      MIGRATION_DATABASE_URL: implicitUrl.toString(),
      PGDATABASE: 'salesmora_production',
      ...passwords,
    },
    encoding: 'utf8',
    timeout: 15_000,
  });
  assert.equal(legacy.status, 1, 'legacy script must reject an implicitly selected production database');
  assert.match(legacy.stderr, /Use the guarded role provisioner for production/);
  assert.equal((await db('pg_roles').whereIn('rolname', roles)).length, 0, 'legacy script makes no changes');

  const restrictedPassword = randomBytes(24).toString('hex');
  await db.raw(`CREATE ROLE restricted_creator LOGIN CREATEROLE PASSWORD '${restrictedPassword}'`);
  for (const setting of ['log_statement', 'log_duration', 'log_min_duration_statement', 'log_min_error_statement']) {
    await db.raw('GRANT SET ON PARAMETER ?? TO restricted_creator', [setting]);
  }
  const restrictedUrl = new URL(url);
  restrictedUrl.username = 'restricted_creator';
  restrictedUrl.password = restrictedPassword;
  const config = {
    ROLE_PROVISION_ENV: 'local-test',
    ROLE_PROVISION_CONFIRM: 'isolated_test_cluster',
    ROLE_PROVISION_DATABASE_URL: restrictedUrl.toString(),
    ...passwords,
  };
  await db.raw('CREATE ROLE salesmora_audit_verifier NOLOGIN');
  await assert.rejects(provisionDatabaseRoles({
    ...config, ROLE_PROVISION_DATABASE_URL: url.toString(),
  }), /failed while checking existing roles/);
  assert.equal((await db('pg_roles').whereIn('rolname', roles)).length, 0, 'existing audit roles block changes');
  await db.raw('DROP ROLE salesmora_audit_verifier');
  await assert.rejects(provisionDatabaseRoles(config), /failed while applying grants/);
  assert.equal((await db('pg_roles').whereIn('rolname', roles)).length, 0, 'failure rolls back roles');

  config.ROLE_PROVISION_DATABASE_URL = url.toString();
  await provisionDatabaseRoles(config);
  const facts = await db.raw<{ rows: { name: string; login: boolean; elevated: boolean }[] }>(`
    SELECT rolname AS name, rolcanlogin AS login,
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS elevated
    FROM pg_roles WHERE rolname IN (?, ?, ?, ?) ORDER BY rolname
  `, roles);
  assert.deepEqual(facts.rows.map(row => [row.name, row.login, row.elevated]), [
    ['salesmora_admin_app', true, false],
    ['salesmora_runtime', false, false],
    ['salesmora_web', true, false],
    ['salesmora_worker', true, false],
  ]);
  const privileges = await db.raw<{ rows: {
    webSelect: boolean; webDdl: boolean; workerSelect: boolean; adminSelect: boolean;
    migrationRead: boolean; staffRead: boolean; adminAccounts: boolean;
  }[] }>(`
    SELECT has_table_privilege('salesmora_web', 'public.users', 'SELECT') AS "webSelect",
      has_schema_privilege('salesmora_web', 'public', 'CREATE') AS "webDdl",
      has_table_privilege('salesmora_worker', 'public.users', 'SELECT') AS "workerSelect",
      has_table_privilege('salesmora_admin_app', 'public.users', 'SELECT') AS "adminSelect",
      has_table_privilege('salesmora_web', 'public.knex_migrations', 'SELECT') AS "migrationRead",
      has_table_privilege('salesmora_worker', 'admin."staffUsers"', 'SELECT') AS "staffRead",
      has_table_privilege('salesmora_admin_app', 'public.accounts', 'SELECT') AS "adminAccounts"
  `);
  assert.deepEqual(privileges.rows[0], {
    webSelect: true, webDdl: false, workerSelect: true, adminSelect: true,
    migrationRead: false, staffRead: false, adminAccounts: false,
  });

  const webUrl = new URL(url);
  webUrl.username = 'salesmora_web';
  webUrl.password = passwords.DB_WEB_PASSWORD;
  web = createDatabase(webUrl.toString());
  await web('users').select('id').limit(1);
  const workerUrl = new URL(url);
  workerUrl.username = 'salesmora_worker';
  workerUrl.password = passwords.DB_WORKER_PASSWORD;
  worker = createDatabase(workerUrl.toString());
  await worker('users').select('id').limit(1);
  const adminUrl = new URL(url);
  adminUrl.username = 'salesmora_admin_app';
  adminUrl.password = passwords.DB_ADMIN_APP_PASSWORD;
  admin = createDatabase(adminUrl.toString());
  await admin('users').select('id').limit(1);
  await assert.rejects(provisionDatabaseRoles(config), /failed while checking existing roles/);
  await web('users').select('id').limit(1);
  const logResult = spawnSync('docker', ['logs', name], { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 });
  assert.equal(logResult.status, 0, 'PostgreSQL logs must be readable');
  const logs = logResult.stdout + logResult.stderr;
  assert(logs.includes('statement:'), 'statement logging must be enabled for the rehearsal');
  for (const password of Object.values(passwords)) {
    assert(!logs.includes(password), 'role password must not appear in PostgreSQL logs');
    assert(!logs.includes(pg.escapeLiteral(password)), 'escaped role password must not appear in PostgreSQL logs');
  }
  console.log('PASS isolated migrated role creation, permissions, duplicate rejection, rollback and log protection');
} finally {
  await web?.destroy();
  await worker?.destroy();
  await admin?.destroy();
  await db?.destroy();
  if (started) execFileSync('docker', ['stop', name], { stdio: 'pipe' });
}
