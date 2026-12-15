import { createHash, randomUUID } from 'node:crypto';
import { PassThrough, Readable, type Writable } from 'node:stream';
import { createStreamingFileEncryption, type Knex } from '@salesmora/data';
import { writeEncryptedDatabaseDump } from './backup-database';
import { copyVerifiedBackupFile } from './backup-file';
import { withBackupSnapshot, type BackupFileObject } from './backup-snapshot';

interface BackupSource {
  getStream(key: string): Promise<Readable>;
}

interface BackupDestination extends BackupSource {
  putStream(key: string, stream: Readable): Promise<void>;
  delete(key: string): Promise<void>;
}

type BackupStage = 'database snapshot' | 'file copy' | 'manifest' | 'completion marker';

export class BackupUploadError extends Error {
  constructor(readonly stage: BackupStage, readonly cleanupFailures: number) {
    super(`Backup ${stage} failed${cleanupFailures ? `; ${cleanupFailures} cleanup operation(s) failed` : ''}`);
    this.name = 'BackupUploadError';
  }
}

async function upload<T>(
  destination: BackupDestination,
  key: string,
  produce: (stream: Writable) => Promise<T>,
): Promise<T> {
  const stream = new PassThrough();
  const uploading = Promise.resolve().then(() => destination.putStream(key, stream));
  const producing = Promise.resolve().then(() => produce(stream));
  try {
    const [result] = await Promise.all([producing, uploading]);
    return result;
  } catch (error) {
    stream.destroy();
    await Promise.allSettled([producing, uploading]);
    throw error;
  }
}

async function verifyUploaded(
  destination: BackupDestination,
  key: string,
  expected: { sha256: string; size: number },
): Promise<void> {
  const stream = await destination.getStream(key);
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of stream) {
    if (!(chunk instanceof Uint8Array)) throw new Error('Invalid stored backup stream');
    size += chunk.length;
    if (!Number.isSafeInteger(size)) throw new Error('Stored backup object is too large');
    hash.update(chunk);
  }
  if (size !== expected.size || hash.digest('hex') !== expected.sha256) {
    throw new Error('Stored backup object integrity check failed');
  }
}

function digest(bytes: Buffer) {
  return { sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
}

export async function uploadBackup(input: {
  db: Knex;
  connection: string;
  source: BackupSource;
  destination: BackupDestination;
  backupKey: Buffer;
  backupKeyId: string;
  fileMasterKey: Buffer;
}): Promise<{ runId: string; fileCount: number }> {
  if (input.backupKey.length !== 32 || input.fileMasterKey.length !== 32) {
    throw new Error('Backup and file master keys must be 32 bytes');
  }
  if (!/^[a-z0-9._-]{1,64}$/i.test(input.backupKeyId)) throw new Error('Invalid backup key identifier');

  const runId = randomUUID();
  const prefix = `daily/${runId}`;
  const uploaded: string[] = [];
  let stage: BackupStage = 'database snapshot';
  const reserve = (suffix: string) => {
    const key = `${prefix}/${suffix}`;
    uploaded.push(key);
    return key;
  };

  try {
    const snapshot = await withBackupSnapshot(input.db, async (snapshotId, objects) => {
      const databaseKey = reserve('database');
      const database = await upload(input.destination, databaseKey, stream => writeEncryptedDatabaseDump({
        connection: input.connection, snapshotId, backupKey: input.backupKey, destination: stream,
      }));
      await verifyUploaded(input.destination, databaseKey, database);
      const files: BackupFileObject[] = [];
      for await (const object of objects) files.push(object);
      return { databaseKey, database, files };
    });

    stage = 'file copy';
    const files: { sourceKey: string; backupKey: string; kind: BackupFileObject['kind']; sha256: string; size: number }[] = [];
    for (const object of snapshot.files) {
      const backupKey = reserve(`objects/${files.length}`);
      const source = await input.source.getStream(object.key);
      let verification: { sha256: string; size: number };
      try {
        verification = await upload(input.destination, backupKey, stream => copyVerifiedBackupFile({
          source, destination: stream, encryptedDekB64: object.encryptedDekB64, fileMasterKey: input.fileMasterKey,
        }));
      } finally {
        source.destroy();
      }
      await verifyUploaded(input.destination, backupKey, verification);
      files.push({ sourceKey: object.key, backupKey, kind: object.kind, ...verification });
    }

    stage = 'manifest';
    const manifest = Buffer.from(JSON.stringify({
      version: 1, runId, database: { key: snapshot.databaseKey, ...snapshot.database }, files,
    }));
    const encryption = createStreamingFileEncryption(input.backupKey);
    const encryptedManifest = Buffer.concat([encryption.cipher.update(manifest), encryption.cipher.final()]);
    manifest.fill(0);
    const manifestKey = reserve('manifest');
    await input.destination.putStream(manifestKey, Readable.from([encryptedManifest]));
    const manifestDigest = digest(encryptedManifest);
    await verifyUploaded(input.destination, manifestKey, manifestDigest);

    stage = 'completion marker';
    const marker = Buffer.from(JSON.stringify({
      version: 1,
      backupKeyId: input.backupKeyId,
      manifest: {
        key: manifestKey,
        encryptedDekB64: encryption.dekEnvelope.toString('base64'),
        fileIvB64: encryption.fileIv.toString('base64'),
        fileAuthTagB64: encryption.cipher.getAuthTag().toString('base64'),
        ...manifestDigest,
      },
    }));
    const markerKey = reserve('complete');
    await input.destination.putStream(markerKey, Readable.from([marker]));
    await verifyUploaded(input.destination, markerKey, digest(marker));
    return { runId, fileCount: files.length };
  } catch {
    const failures = await Promise.allSettled(uploaded.reverse().map(key => input.destination.delete(key)));
    const failed = failures.filter(result => result.status === 'rejected').length;
    throw new BackupUploadError(stage, failed);
  }
}
