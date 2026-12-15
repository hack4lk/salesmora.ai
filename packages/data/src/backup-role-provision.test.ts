import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { backupRoleProvisionConfig, provisionBackupRole } from './backup-role-provision';

const local = {
  BACKUP_PROVISION_ENV: 'local-test',
  BACKUP_PROVISION_DATABASE_URL: 'postgres://fixture:fixture-secret@localhost/example_test',
  BACKUP_PROVISION_ROLE: 'backup_provision_0123456789abcdef',
  BACKUP_PROVISION_PASSWORD: 'fictional-password-with-24-characters',
};
const production = {
  ...local,
  BACKUP_PROVISION_ENV: 'production',
  BACKUP_PROVISION_DATABASE_URL: 'postgres://salesmora:fixture-secret@postgres.railway.internal/salesmora_production',
  BACKUP_PROVISION_ROLE: 'salesmora_backup',
  BACKUP_PROVISION_CONFIRM: 'salesmora_production',
  RAILWAY_PROJECT_ID: 'e0865ab2-d136-4e6c-a1bd-e96af3e52e74',
  RAILWAY_ENVIRONMENT_ID: 'abfca907-f4a9-490d-91aa-79afd1ef0e2c',
  RAILWAY_SERVICE_NAME: 'backup-provision',
};

describe('backup role provisioning configuration', () => {
  it('accepts a uniquely named local test target', () => {
    expect(backupRoleProvisionConfig(local).database).toBe('example_test');
  });

  it('accepts only the designated production service and database', () => {
    expect(backupRoleProvisionConfig(production).database).toBe('salesmora_production');
  });

  it.each([
    { BACKUP_PROVISION_ENV: 'production' },
    { BACKUP_PROVISION_ENV: '' },
    { BACKUP_PROVISION_DATABASE_URL: 'postgres://u:p@postgres.railway.internal/example_test' },
    { BACKUP_PROVISION_DATABASE_URL: 'postgres://u:p@localhost/production' },
    { BACKUP_PROVISION_DATABASE_URL: 'postgres://u:p@localhost/example_test?host=other' },
    { BACKUP_PROVISION_ROLE: 'salesmora_backup' },
    { BACKUP_PROVISION_PASSWORD: 'short' },
    { DATABASE_URL: local.BACKUP_PROVISION_DATABASE_URL },
  ])('rejects unsafe settings without leaking credentials', async overrides => {
    await expect(provisionBackupRole({ ...local, ...overrides })).rejects.toThrow();
    try {
      backupRoleProvisionConfig({ ...local, ...overrides });
    } catch (error) {
      expect(String(error)).not.toContain('fixture-secret');
      expect(String(error)).not.toContain(local.BACKUP_PROVISION_PASSWORD);
    }
  });

  it.each([
    { BACKUP_PROVISION_CONFIRM: '' },
    { RAILWAY_PROJECT_ID: 'other' },
    { RAILWAY_ENVIRONMENT_ID: 'other' },
    { RAILWAY_SERVICE_NAME: 'other' },
    { BACKUP_PROVISION_ROLE: 'other' },
    { BACKUP_PROVISION_DATABASE_URL: 'postgres://salesmora:fixture-secret@other.railway.internal/salesmora_production' },
    { BACKUP_PROVISION_DATABASE_URL: 'postgres://other:fixture-secret@postgres.railway.internal/salesmora_production' },
    { BACKUP_PROVISION_DATABASE_URL: 'postgres://salesmora:fixture-secret@postgres.railway.internal/other' },
    { BACKUP_PROVISION_DATABASE_URL: 'postgres://salesmora:fixture-secret@postgres.railway.internal/salesmora_production?host=other' },
  ])('rejects mismatched production targets without exposing secrets', overrides => {
    try {
      backupRoleProvisionConfig({ ...production, ...overrides });
      expect.fail('Expected configuration to be rejected');
    } catch (error) {
      expect(String(error)).not.toContain('fixture-secret');
      expect(String(error)).not.toContain(production.BACKUP_PROVISION_PASSWORD);
      expect(String(error)).not.toContain('Expected configuration to be rejected');
    }
  });

  it('fails closed at the CLI without printing secrets', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'backup-role-provision-cli.ts'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env: { PATH: process.env.PATH, ...local, BACKUP_PROVISION_ENV: 'production' },
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Invalid backup role provisioning connection or target');
    expect(result.stderr).not.toContain('fixture-secret');
    expect(result.stderr).not.toContain(local.BACKUP_PROVISION_PASSWORD);
  });
});
