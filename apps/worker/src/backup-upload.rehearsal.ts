import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, createStorageAdapter, createStreamingFileDecryption, createStreamingFileEncryption } from '@salesmora/data';
import { uploadBackup } from './backup-upload';

const env = fileURLToPath(new URL('../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL ?? '';
const dbUrl = new URL(connection);
const storageUrl = new URL(process.env.OBJECT_STORAGE_ENDPOINT ?? 'http://127.0.0.1:59000');
if (
  !['localhost', '127.0.0.1'].includes(dbUrl.hostname) ||
  !dbUrl.pathname.endsWith('_test') ||
  connection === process.env.DATABASE_URL ||
  !['localhost', '127.0.0.1'].includes(storageUrl.hostname) ||
  storageUrl.protocol !== 'http:' || storageUrl.port !== '59000' ||
  !process.env.OBJECT_STORAGE_ACCESS_KEY_ID || !process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY
) throw new Error('Use an isolated local test database and RustFS.');

const suffix = randomBytes(8).toString('hex');
const dbName = `backup_upload_${suffix}_test`;
const sourceBucket = `backup-test-source-${suffix}`;
const destinationBucket = `backup-test-target-${suffix}`;
const directory = mkdtempSync(join(tmpdir(), 'salesmora-upload-test-'));
const executable = join(directory, 'pg_dump');
const originalPath = process.env.PATH;
const awsEnv: NodeJS.ProcessEnv = {
  PATH: originalPath,
  HOME: process.env.HOME,
  AWS_ACCESS_KEY_ID: process.env.OBJECT_STORAGE_ACCESS_KEY_ID,
  AWS_SECRET_ACCESS_KEY: process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY,
  AWS_DEFAULT_REGION: 'us-east-1',
  AWS_EC2_METADATA_DISABLED: 'true',
  AWS_PAGER: '',
};
const aws = (...args: string[]) => execFileSync('aws', [
  '--endpoint-url', storageUrl.origin, 's3api', ...args,
], { env: awsEnv, encoding: 'utf8' });
const storageConfig = {
  endpoint: storageUrl.origin,
  region: 'us-east-1',
  accessKeyId: process.env.OBJECT_STORAGE_ACCESS_KEY_ID,
  secretAccessKey: process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY,
  forcePathStyle: true,
};
const source = createStorageAdapter({ ...storageConfig, bucket: sourceBucket });
const destination = createStorageAdapter({ ...storageConfig, bucket: destinationBucket });
const control = createDatabase(connection);
let db: ReturnType<typeof createDatabase> | undefined;
let createdDatabase = false;
let createdSource = false;
let createdDestination = false;

function list(bucket: string): string[] {
  const response: { Contents?: { Key: string }[]; IsTruncated?: boolean } = JSON.parse(
    aws('list-objects-v2', '--bucket', bucket),
  );
  if (response.IsTruncated) throw new Error('Unexpected paginated test bucket');
  return (response.Contents ?? []).map(object => object.Key).sort();
}

try {
  writeFileSync(executable, `#!/bin/sh
exec docker exec -i --env PGHOST=127.0.0.1 --env PGPORT=5432 --env PGUSER --env PGPASSWORD --env PGDATABASE --env PGAPPNAME salesmora-postgres-1 pg_dump "$@"
`, { mode: 0o700 });
  process.env.PATH = `${directory}${delimiter}${originalPath ?? ''}`;
  aws('create-bucket', '--bucket', sourceBucket);
  createdSource = true;
  aws('create-bucket', '--bucket', destinationBucket);
  createdDestination = true;
  await control.raw('CREATE DATABASE ??', [dbName]);
  createdDatabase = true;
  dbUrl.pathname = `/${dbName}`;
  db = createDatabase(dbUrl.toString());
  await db.raw(`
    CREATE TABLE files (
      id uuid PRIMARY KEY, "storageKey" text NOT NULL, "encryptedDekB64" text NOT NULL,
      "thumbnailStorageKey" text, "thumbnailEncryptedDekB64" text,
      "heicOriginalStorageKey" text, "heicOriginalEncryptedDekB64" text,
      "deletedAt" timestamptz
    )
  `);
  const fileMasterKey = Buffer.alloc(32, 7);
  const backupKey = Buffer.alloc(32, 8);
  const file = createStreamingFileEncryption(fileMasterKey);
  const ciphertext = Buffer.concat([file.cipher.update('fictional file'), file.cipher.final()]);
  const fileBytes = Buffer.concat([file.fileIv, file.cipher.getAuthTag(), ciphertext]);
  await source.put('fixture-file', { data: fileBytes });
  await db('files').insert({
    id: randomUUID(), storageKey: 'fixture-file', encryptedDekB64: file.dekEnvelope.toString('base64'),
  });
  const containerUrl = new URL(dbUrl);
  containerUrl.hostname = '127.0.0.1';
  containerUrl.port = '5432';
  const input = {
    db, connection: containerUrl.toString(), source, destination,
    backupKey, backupKeyId: 'v1', fileMasterKey,
  };
  const result = await uploadBackup(input);
  assert.equal(result.fileCount, 1);
  const marker = JSON.parse((await destination.get(`daily/${result.runId}/complete`)).toString());
  const encryptedManifest = await destination.get(marker.manifest.key);
  const decipher = createStreamingFileDecryption(
    backupKey,
    Buffer.from(marker.manifest.encryptedDekB64, 'base64'),
    Buffer.from(marker.manifest.fileIvB64, 'base64'),
    Buffer.from(marker.manifest.fileAuthTagB64, 'base64'),
  );
  const manifest = JSON.parse(Buffer.concat([decipher.update(encryptedManifest), decipher.final()]).toString());
  assert.equal(manifest.files[0].sourceKey, 'fixture-file');
  assert.deepEqual(await destination.get(manifest.files[0].backupKey), fileBytes);
  const before = list(destinationBucket);
  assert.equal(before.length, 4);

  const damaged = Buffer.from(fileBytes);
  damaged[damaged.length - 1] ^= 1;
  await source.put('fixture-file', { data: damaged });
  await assert.rejects(uploadBackup(input), /Backup file copy failed/);
  assert.deepEqual(list(destinationBucket), before);
  console.log('PASS isolated PostgreSQL and RustFS backup upload and failure cleanup');
} finally {
  if (originalPath === undefined) delete process.env.PATH;
  else process.env.PATH = originalPath;
  await db?.destroy();
  if (createdDatabase) await control.raw('DROP DATABASE ??', [dbName]);
  await control.destroy();
  if (createdSource) {
    for (const key of list(sourceBucket)) await source.delete(key);
    aws('delete-bucket', '--bucket', sourceBucket);
  }
  if (createdDestination) {
    for (const key of list(destinationBucket)) await destination.delete(key);
    aws('delete-bucket', '--bucket', destinationBucket);
  }
  source.close();
  destination.close();
  if (existsSync(executable)) unlinkSync(executable);
  rmdirSync(directory);
}
