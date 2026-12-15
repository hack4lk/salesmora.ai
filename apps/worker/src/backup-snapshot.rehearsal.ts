import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '@salesmora/data';
import { withBackupSnapshot } from './backup-snapshot';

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

const schema = `backup_snapshot_${randomBytes(8).toString('hex')}`;
const control = createDatabase(connection);
url.searchParams.set('options', `-csearch_path=${schema}`);
const db = createDatabase(url.toString());
let created = false;

try {
  await control.raw('CREATE SCHEMA ??', [schema]);
  created = true;
  await control.raw(`
    CREATE TABLE ??.files (
      id uuid PRIMARY KEY,
      "storageKey" text NOT NULL,
      "encryptedDekB64" text NOT NULL,
      "thumbnailStorageKey" text,
      "thumbnailEncryptedDekB64" text,
      "heicOriginalStorageKey" text,
      "heicOriginalEncryptedDekB64" text,
      "deletedAt" timestamptz
    )
  `, [schema]);

  const fileId = randomUUID();
  await control.withSchema(schema).table('files').insert([
    {
      id: fileId, storageKey: 'original', encryptedDekB64: 'original-key',
      thumbnailStorageKey: 'thumbnail', thumbnailEncryptedDekB64: 'thumbnail-key',
      heicOriginalStorageKey: 'heic', heicOriginalEncryptedDekB64: 'heic-key',
    },
    ...Array.from({ length: 205 }, (_, i) => ({
      id: randomUUID(), storageKey: `other-${i}`, encryptedDekB64: 'key',
    })),
    { id: randomUUID(), storageKey: 'deleted', encryptedDekB64: 'key', deletedAt: new Date() },
  ]);

  await withBackupSnapshot(db, async (snapshotId, objects) => {
    assert.match(snapshotId, /^[0-9a-f-]+$/i);
    await control.withSchema(schema).table('files').where({ id: fileId })
      .update({ storageKey: 'changed', encryptedDekB64: 'changed-key' });
    await db.transaction(async trx => {
      await trx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await trx.raw(`SET TRANSACTION SNAPSHOT '${snapshotId}'`);
      const row = await trx('files').where({ id: fileId }).first('storageKey');
      assert.equal(row.storageKey, 'original');
    });

    const inventory = [];
    for await (const entry of objects) inventory.push(entry);
    assert.equal(inventory.length, 208);
    assert.deepEqual(inventory.find(entry => entry.kind === 'original' && entry.key === 'original'), {
      kind: 'original', key: 'original', encryptedDekB64: 'original-key',
    });
    assert(inventory.some(entry => entry.kind === 'thumbnail' && entry.key === 'thumbnail'));
    assert(inventory.some(entry => entry.kind === 'heic-original' && entry.key === 'heic'));
    assert(!inventory.some(entry => entry.key === 'changed' || entry.key === 'deleted'));
  });

  await control.withSchema(schema).table('files').where({ id: fileId })
    .update({ thumbnailEncryptedDekB64: null });
  await assert.rejects(withBackupSnapshot(db, async (_snapshotId, objects) => {
    for await (const entry of objects) void entry;
  }), /Incomplete thumbnail file metadata/);

  await assert.rejects(withBackupSnapshot(db, async () => {
    throw new Error('consumer failed');
  }), /consumer failed/);
  console.log('PASS backup snapshot inventory and failure handling');
} finally {
  await db.destroy();
  if (created) await control.raw('DROP SCHEMA ?? CASCADE', [schema]);
  await control.destroy();
}
