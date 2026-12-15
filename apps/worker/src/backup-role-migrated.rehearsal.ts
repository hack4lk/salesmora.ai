import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createDatabase, createStreamingFileDecryption, initializeWorkspacePolicy } from '@salesmora/data';
import { migrateFreshBaseline } from '@salesmora/data/baseline-runner';
import { writeEncryptedDatabaseDump } from './backup-database';
import { assertReadOnlyBackupRole } from './backup-role';
import { withBackupSnapshot } from './backup-snapshot';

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
const database = `backup_migrated_${suffix}_test`;
const role = `backup_migrated_${suffix}`;
const password = randomBytes(32).toString('hex');
const control = createDatabase(connection);
const directory = mkdtempSync(join(tmpdir(), 'salesmora-backup-role-test-'));
const executable = join(directory, 'pg_dump');
const originalPath = process.env.PATH;
let owner: ReturnType<typeof createDatabase> | undefined;
let backup: ReturnType<typeof createDatabase> | undefined;
let createdDatabase = false;
let createdRole = false;

try {
  writeFileSync(executable, `#!/bin/sh
exec docker exec -i --env PGHOST=127.0.0.1 --env PGPORT=5432 --env PGUSER --env PGPASSWORD --env PGDATABASE --env PGAPPNAME salesmora-postgres-1 pg_dump "$@"
`, { mode: 0o700 });
  process.env.PATH = `${directory}${delimiter}${originalPath ?? ''}`;
  await control.raw('CREATE DATABASE ??', [database]);
  createdDatabase = true;
  url.pathname = `/${database}`;
  owner = createDatabase(url.toString());
  await migrateFreshBaseline(owner);
  await control.raw(
    `CREATE ROLE ?? LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`,
    [role],
  );
  createdRole = true;
  await control.raw('GRANT pg_read_all_data TO ??', [role]);
  const backupUrl = new URL(url);
  backupUrl.username = role;
  backupUrl.password = password;
  backup = createDatabase(backupUrl.toString());

  await owner.withSchema('admin').table('staffUsers').insert({
    id: 'backup-fixture', name: 'Backup fixture', email: 'backup@example.test',
    emailVerified: false, createdAt: new Date(), updatedAt: new Date(),
  });
  const userId = randomUUID();
  const workspaceId = randomUUID();
  await owner('users').insert({
    id: userId, name: 'Backup fixture', email: 'user@example.test',
    createdAt: new Date(), updatedAt: new Date(), termsVersion: 'test', termsAcceptedAt: new Date(),
  });
  await owner.transaction(async trx => {
    await trx('workspaces').insert({
      id: workspaceId, ownerId: userId, businessName: 'Backup fixture',
      businessType: 'test', postalCode: '', serviceRange: '',
    });
    await trx('workspaceMemberships').insert({ workspaceId, userId, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId, userId });
  });
  await owner('files').insert({
    id: randomUUID(), workspaceId, entityType: 'job', entityId: randomUUID(), uploadedByUserId: userId,
    name: 'fixture', mimeType: 'text/plain', sizeBytes: 1, storageKey: 'fixture-original',
    encryptedDekB64: 'fixture-key',
  });
  await assertReadOnlyBackupRole(backup);
  const unsafe = await owner.raw<{ rows: { name: string }[] }>(`
    SELECT n.nspname || '.' || c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname <> 'information_schema'
      AND c.relkind IN ('r', 'p') AND (c.relrowsecurity OR c.relforcerowsecurity)
  `);
  assert.deepEqual(unsafe.rows, [], 'row-level security needs separate review');
  const unreadable = await backup.raw<{ rows: { name: string }[] }>(`
    SELECT n.nspname || '.' || c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname <> 'information_schema'
      AND ((c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND NOT has_table_privilege(current_user, c.oid, 'SELECT'))
        OR (c.relkind = 'S' AND NOT has_sequence_privilege(current_user, c.oid, 'SELECT')))
  `);
  assert.deepEqual(unreadable.rows, [], 'backup role must read all tables and sequences');
  await assert.rejects(backup('users').update({ name: 'denied' }), { code: '42501' });
  await assert.rejects(backup.withSchema('admin').table('staffUsers').delete(), { code: '42501' });
  await assert.rejects(backup.raw('CREATE TABLE public.backup_forbidden (id integer)'), { code: '42501' });

  const key = Buffer.alloc(32, 7);
  const chunks: Buffer[] = [];
  await withBackupSnapshot(backup, async (snapshotId, objects) => {
    const inventory = [];
    for await (const entry of objects) inventory.push(entry);
    assert.deepEqual(inventory.map(entry => entry.key), ['fixture-original']);
    const containerUrl = new URL(backupUrl);
    containerUrl.hostname = '127.0.0.1';
    containerUrl.port = '5432';
    const envelope = await writeEncryptedDatabaseDump({
      connection: containerUrl.toString(), snapshotId, backupKey: key,
      destination: new Writable({
        write(chunk: Buffer, _encoding, callback) {
          chunks.push(Buffer.from(chunk));
          callback();
        },
      }),
    });
    const decipher = createStreamingFileDecryption(
      key, Buffer.from(envelope.encryptedDekB64, 'base64'),
      Buffer.from(envelope.fileIvB64, 'base64'), Buffer.from(envelope.fileAuthTagB64, 'base64'),
    );
    const archive = Buffer.concat([decipher.update(Buffer.concat(chunks)), decipher.final()]);
    const listing = execFileSync('docker', [
      'exec', '-i', 'salesmora-postgres-1', 'pg_restore', '--list',
    ], { input: archive, encoding: 'utf8' });
    assert.match(listing, /TABLE DATA public files /);
    assert.match(listing, /TABLE DATA admin staffUsers /);
    const fileData = execFileSync('docker', [
      'exec', '-i', 'salesmora-postgres-1', 'pg_restore', '--data-only',
      '--schema=public', '--table=files', '--file=-',
    ], { input: archive, encoding: 'utf8' });
    assert(fileData.includes('fixture-original'));
    const adminData = execFileSync('docker', [
      'exec', '-i', 'salesmora-postgres-1', 'pg_restore', '--data-only',
      '--schema=admin', '--table=staffUsers', '--file=-',
    ], { input: archive, encoding: 'utf8' });
    assert(adminData.includes('backup-fixture'));
  });
  console.log('PASS migrated backup role guard, write denials, snapshot and encrypted dump');
} finally {
  if (originalPath === undefined) delete process.env.PATH;
  else process.env.PATH = originalPath;
  await backup?.destroy();
  await owner?.destroy();
  if (createdDatabase) await control.raw('DROP DATABASE ??', [database]);
  if (createdRole) await control.raw('DROP ROLE ??', [role]);
  await control.destroy();
  if (existsSync(executable)) unlinkSync(executable);
  rmdirSync(directory);
}
