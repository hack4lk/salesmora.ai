import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createDatabase, createStreamingFileDecryption } from '@salesmora/data';
import { withBackupSnapshot } from './backup-snapshot';
import { writeEncryptedDatabaseDump } from './backup-database';

const env = fileURLToPath(new URL('../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL ?? '';
const url = new URL(connection);
if (
  !['localhost', '127.0.0.1'].includes(url.hostname) ||
  !url.pathname.endsWith('_test') ||
  connection === process.env.DATABASE_URL
) {
  throw new Error('Use an isolated local test database.');
}

const name = `backup_${randomBytes(8).toString('hex')}_test`;
const control = createDatabase(connection);
const directory = mkdtempSync(join(tmpdir(), 'salesmora-pg-dump-test-'));
const executable = join(directory, 'pg_dump');
const originalPath = process.env.PATH;
let created = false;
let db: ReturnType<typeof createDatabase> | undefined;

try {
  writeFileSync(executable, `#!/bin/sh
exec docker exec -i --env PGHOST=127.0.0.1 --env PGPORT=5432 --env PGUSER --env PGPASSWORD --env PGDATABASE --env PGAPPNAME salesmora-postgres-1 pg_dump "$@"
`, { mode: 0o700 });
  process.env.PATH = `${directory}${delimiter}${originalPath ?? ''}`;
  await control.raw('CREATE DATABASE ??', [name]);
  created = true;
  url.pathname = `/${name}`;
  db = createDatabase(url.toString());
  const scratch = db;
  await scratch.raw(`
    CREATE TABLE files (
      id uuid PRIMARY KEY, "storageKey" text NOT NULL, "encryptedDekB64" text NOT NULL,
      "thumbnailStorageKey" text, "thumbnailEncryptedDekB64" text,
      "heicOriginalStorageKey" text, "heicOriginalEncryptedDekB64" text,
      "deletedAt" timestamptz
    )
  `);
  await scratch('files').insert({ id: randomUUID(), storageKey: 'before_snapshot', encryptedDekB64: 'fixture' });
  const key = Buffer.alloc(32, 7);
  const chunks: Buffer[] = [];

  await withBackupSnapshot(scratch, async (snapshotId, objects) => {
    await scratch('files').insert({ id: randomUUID(), storageKey: 'after_snapshot', encryptedDekB64: 'fixture' });
    const inventory = [];
    for await (const entry of objects) inventory.push(entry);
    assert.deepEqual(inventory.map(entry => entry.key), ['before_snapshot']);

    const containerUrl = new URL(url);
    containerUrl.hostname = '127.0.0.1';
    containerUrl.port = '5432';
    const envelope = await writeEncryptedDatabaseDump({
      connection: containerUrl.toString(),
      snapshotId,
      backupKey: key,
      destination: new Writable({
        write(chunk: Buffer, _encoding, callback) {
          chunks.push(Buffer.from(chunk));
          callback();
        },
      }),
    });
    const decipher = createStreamingFileDecryption(
      key,
      Buffer.from(envelope.encryptedDekB64, 'base64'),
      Buffer.from(envelope.fileIvB64, 'base64'),
      Buffer.from(envelope.fileAuthTagB64, 'base64'),
    );
    const archive = Buffer.concat([decipher.update(Buffer.concat(chunks)), decipher.final()]);
    assert.equal(archive.subarray(0, 5).toString(), 'PGDMP');
    const data = execFileSync('docker', [
      'exec', '-i', 'salesmora-postgres-1', 'pg_restore', '--data-only', '--table=files', '--file=-',
    ], { input: archive, encoding: 'utf8' });
    assert(data.includes('before_snapshot'));
    assert(!data.includes('after_snapshot'));
  });
  console.log('PASS encrypted PostgreSQL 17 dump uses the exported file snapshot');
} finally {
  if (originalPath === undefined) delete process.env.PATH;
  else process.env.PATH = originalPath;
  await db?.destroy();
  if (created) await control.raw('DROP DATABASE ??', [name]);
  await control.destroy();
  if (existsSync(executable)) unlinkSync(executable);
  rmdirSync(directory);
}
