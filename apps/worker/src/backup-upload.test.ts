import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { createDatabase, createStreamingFileDecryption, createStreamingFileEncryption } from '@salesmora/data';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { writeEncryptedDatabaseDump } from './backup-database';
import { withBackupSnapshot } from './backup-snapshot';
import { uploadBackup } from './backup-upload';

vi.mock('./backup-snapshot', () => ({ withBackupSnapshot: vi.fn() }));
vi.mock('./backup-database', () => ({ writeEncryptedDatabaseDump: vi.fn() }));

class MemoryStorage {
  objects = new Map<string, Buffer>();
  corruptRead = false;
  failDelete = false;

  async putStream(key: string, stream: Readable): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    this.objects.set(key, Buffer.concat(chunks));
  }

  async getStream(key: string): Promise<Readable> {
    const bytes = this.objects.get(key);
    if (!bytes) throw new Error('Missing fixture object');
    return Readable.from([this.corruptRead ? Buffer.from('corrupt') : bytes]);
  }

  async delete(key: string): Promise<void> {
    if (this.failDelete) throw new Error('Fixture cleanup failure');
    this.objects.delete(key);
  }
}

const backupKey = Buffer.alloc(32, 7);
const fileKey = Buffer.alloc(32, 8);
const db = createDatabase('postgres://fixture:fixture@localhost/fixture_test');

afterEach(() => vi.resetAllMocks());
afterAll(async () => db.destroy());

function setup() {
  const encryption = createStreamingFileEncryption(fileKey);
  const ciphertext = Buffer.concat([encryption.cipher.update('fictional file'), encryption.cipher.final()]);
  const source = new MemoryStorage();
  source.objects.set('workspace/private-file', Buffer.concat([
    encryption.fileIv, encryption.cipher.getAuthTag(), ciphertext,
  ]));
  const destination = new MemoryStorage();
  vi.mocked(withBackupSnapshot).mockImplementation(async (_db, consume) => consume('00000003-1', (async function* () {
    yield { key: 'workspace/private-file', kind: 'original', encryptedDekB64: encryption.dekEnvelope.toString('base64') };
  })()));
  const archive = Buffer.from('fictional encrypted database');
  vi.mocked(writeEncryptedDatabaseDump).mockImplementation(async input => {
    input.destination.end(archive);
    return {
      encryptedDekB64: 'encrypted-key', fileIvB64: 'iv', fileAuthTagB64: 'tag',
      sha256: createHash('sha256').update(archive).digest('hex'), size: archive.length,
    };
  });
  return {
    source, destination,
    input: {
      db, connection: 'postgres://fixture:fixture@localhost/fixture_test',
      source, destination, backupKey, backupKeyId: 'v1', fileMasterKey: fileKey,
    },
  };
}

describe('backup upload orchestration', () => {
  it('publishes the marker only after verified encrypted uploads', async () => {
    const { destination, input } = setup();
    const result = await uploadBackup(input);
    expect(result.fileCount).toBe(1);
    const prefix = `daily/${result.runId}`;
    const markerBytes = destination.objects.get(`${prefix}/complete`);
    expect(markerBytes).toBeDefined();
    const markerText = markerBytes?.toString() ?? '';
    expect(markerText).not.toContain('workspace/private-file');
    const marker = JSON.parse(markerText);
    expect(marker.backupKeyId).toBe('v1');
    const encryptedManifest = destination.objects.get(marker.manifest.key);
    expect(encryptedManifest).toBeDefined();
    const decipher = createStreamingFileDecryption(
      backupKey,
      Buffer.from(marker.manifest.encryptedDekB64, 'base64'),
      Buffer.from(marker.manifest.fileIvB64, 'base64'),
      Buffer.from(marker.manifest.fileAuthTagB64, 'base64'),
    );
    const manifest = JSON.parse(Buffer.concat([
      decipher.update(encryptedManifest ?? Buffer.alloc(0)), decipher.final(),
    ]).toString());
    expect(manifest.files).toMatchObject([{ sourceKey: 'workspace/private-file', backupKey: `${prefix}/objects/0` }]);
    expect(destination.objects.size).toBe(4);
  });

  it('cleans up uploaded objects and does not publish a marker when a file fails authentication', async () => {
    const { source, destination, input } = setup();
    const bytes = source.objects.get('workspace/private-file');
    if (!bytes) throw new Error('Missing test fixture');
    bytes[bytes.length - 1] ^= 1;
    await expect(uploadBackup(input)).rejects.toThrow('Backup file copy failed');
    expect(destination.objects.size).toBe(0);
  });

  it('rejects a stored database object that fails readback verification', async () => {
    const { destination, input } = setup();
    destination.corruptRead = true;
    await expect(uploadBackup(input)).rejects.toThrow('Backup database snapshot failed');
    expect(destination.objects.size).toBe(0);
  });

  it('reports cleanup failures rather than hiding them', async () => {
    const { destination, input } = setup();
    destination.corruptRead = true;
    destination.failDelete = true;
    await expect(uploadBackup(input)).rejects.toThrow('cleanup operation(s) failed');
  });
});
