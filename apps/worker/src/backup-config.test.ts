import { describe, expect, it } from 'vitest';
import { backupConfiguration } from './backup-config';

const base: NodeJS.ProcessEnv = {
  BACKUP_ENVIRONMENT: 'production',
  BACKUP_DATABASE_URL: 'postgres://backup:fictional@postgres.railway.internal/salesmora_production',
  OBJECT_STORAGE_ENDPOINT: 'https://storage.example.test',
  OBJECT_STORAGE_BUCKET: 'salesmora-production-files',
  OBJECT_STORAGE_REGION: 'iad',
  OBJECT_STORAGE_ACCESS_KEY_ID: 'fixture-source',
  OBJECT_STORAGE_SECRET_ACCESS_KEY: 'fixture-source-secret',
  OBJECT_STORAGE_URL_STYLE: 'virtual',
  BACKUP_R2_ENDPOINT: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com',
  BACKUP_R2_BUCKET: 'salesmora-production-backups',
  BACKUP_R2_ACCESS_KEY_ID: 'fixture-destination',
  BACKUP_R2_SECRET_ACCESS_KEY: 'fixture-destination-secret',
  BACKUP_MASTER_KEY: Buffer.alloc(32, 1).toString('base64'),
  FILE_MASTER_KEY: Buffer.alloc(32, 2).toString('base64'),
  BACKUP_KEY_ID: 'v1',
  BACKUP_HEARTBEAT_URL: 'https://hc-ping.com/01234567-89ab-cdef-0123-456789abcdef',
};

describe('backup service configuration', () => {
  it('requires explicit isolated production storage and keys', () => {
    const config = backupConfiguration(base);
    expect(config.environment).toBe('production');
    expect(config.source.forcePathStyle).toBe(false);
    expect(config.destination).toMatchObject({ region: 'auto', forcePathStyle: true });
    expect(config.backupKey).not.toEqual(config.fileMasterKey);
  });

  it.each([
    { BACKUP_ENVIRONMENT: '' },
    { BACKUP_DATABASE_URL: 'postgres://user:secret@localhost/salesmora' },
    { BACKUP_DATABASE_URL: 'postgres://user:secret@postgres.railway.internal/salesmora_test' },
    { OBJECT_STORAGE_ENDPOINT: 'http://storage.example.test' },
    { BACKUP_R2_ENDPOINT: 'https://not-cloudflare.example.test' },
    { BACKUP_R2_BUCKET: base.OBJECT_STORAGE_BUCKET },
    { OBJECT_STORAGE_URL_STYLE: 'incorrect' },
    { BACKUP_MASTER_KEY: base.FILE_MASTER_KEY },
    { BACKUP_MASTER_KEY: 'not-base64' },
    { BACKUP_KEY_ID: '../bad' },
    { BACKUP_HEARTBEAT_URL: '' },
  ])('rejects unsafe or incomplete production settings without disclosing secrets', overrides => {
    let message = '';
    try {
      backupConfiguration({ ...base, ...overrides });
    } catch (error) {
      message = error instanceof Error ? error.message : 'unexpected';
    }
    expect(message).not.toBe('');
    expect(message).not.toContain('fictional');
    expect(message).not.toContain('fixture-source-secret');
    expect(message).not.toContain('fixture-destination-secret');
  });

  it('only accepts local-test resources when local-test mode is explicit', () => {
    const local = {
      ...base,
      BACKUP_ENVIRONMENT: 'local-test',
      BACKUP_DATABASE_URL: 'postgres://backup:fictional@127.0.0.1:55432/backup_test',
      OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:59000',
      BACKUP_R2_ENDPOINT: 'http://127.0.0.1:59000',
      OBJECT_STORAGE_BUCKET: 'backup-test-source',
      BACKUP_R2_BUCKET: 'backup-test-target',
    };
    expect(backupConfiguration(local).environment).toBe('local-test');
    expect(() => backupConfiguration({ ...local, OBJECT_STORAGE_BUCKET: 'salesmora-dev' }))
      .toThrow('separate buckets');
    expect(() => backupConfiguration({ ...local, BACKUP_DATABASE_URL: base.BACKUP_DATABASE_URL }))
      .toThrow('Invalid backup database connection');
  });
});
