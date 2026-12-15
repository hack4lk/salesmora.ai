import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '@salesmora/data';
import { assertReadOnlyBackupRole } from './backup-role';

const env = fileURLToPath(new URL('../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL ?? '';
const url = new URL(connection);
if (
  !['localhost', '127.0.0.1'].includes(url.hostname) ||
  !url.pathname.endsWith('_test') ||
  connection === process.env.DATABASE_URL
) throw new Error('Use an isolated local test database.');

const suffix = randomBytes(8).toString('hex');
const database = `backup_role_${suffix}_test`;
const role = `backup_role_${suffix}`;
const control = createDatabase(connection);
let scratch: ReturnType<typeof createDatabase> | undefined;
let createdDatabase = false;
let createdRole = false;

try {
  await control.raw('CREATE DATABASE ??', [database]);
  createdDatabase = true;
  await control.raw('CREATE ROLE ?? NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', [role]);
  createdRole = true;
  url.pathname = `/${database}`;
  scratch = createDatabase(url.toString());
  await scratch.raw('CREATE TABLE public.backup_fixture (id integer, value text)');
  await scratch.raw('GRANT SELECT ON public.backup_fixture TO ??', [role]);

  const check = () => {
    if (!scratch) throw new Error('Missing test database');
    return scratch.transaction(async trx => {
      await trx.raw('SET LOCAL ROLE ??', [role]);
      await assertReadOnlyBackupRole(trx);
    });
  };
  await check();
  await scratch.raw('GRANT INSERT ON public.backup_fixture TO ??', [role]);
  await assert.rejects(check(), /role is not read-only/);
  await scratch.raw('REVOKE INSERT ON public.backup_fixture FROM ??', [role]);
  for (const privilege of ['INSERT', 'UPDATE', 'REFERENCES']) {
    await scratch.raw(`GRANT ${privilege} (value) ON public.backup_fixture TO ??`, [role]);
    await assert.rejects(check(), /role is not read-only/, `column-level ${privilege} must be denied`);
    await scratch.raw(`REVOKE ${privilege} (value) ON public.backup_fixture FROM ??`, [role]);
    await check();
  }
  await scratch.raw('GRANT UPDATE (value) ON public.backup_fixture TO PUBLIC');
  await assert.rejects(check(), /role is not read-only/, 'PUBLIC column grants must be denied');
  await scratch.raw('REVOKE UPDATE (value) ON public.backup_fixture FROM PUBLIC');
  await check();
  await scratch.raw('CREATE FUNCTION public.backup_fixture_function() RETURNS integer LANGUAGE sql SECURITY DEFINER AS $$ SELECT 1 $$');
  await assert.rejects(check(), /role is not read-only/);
  await scratch.raw('REVOKE EXECUTE ON FUNCTION public.backup_fixture_function() FROM PUBLIC');
  await check();
  await control.raw('GRANT pg_write_all_data TO ??', [role]);
  await assert.rejects(check(), /role is not read-only/);
  console.log('PASS production backup role safety checks');
} finally {
  await scratch?.destroy();
  if (createdDatabase) await control.raw('DROP DATABASE ??', [database]);
  if (createdRole) await control.raw('DROP ROLE ??', [role]);
  await control.destroy();
}
