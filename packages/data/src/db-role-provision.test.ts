import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { roleProvisionConfig } from './db-role-provision';

const local = {
  ROLE_PROVISION_ENV: 'local-test',
  ROLE_PROVISION_CONFIRM: 'isolated_test_cluster',
  ROLE_PROVISION_DATABASE_URL: 'postgres://fixture:fixture-secret@localhost/example_test',
  DB_WEB_PASSWORD: 'fictional-web-password-at-least-24',
  DB_WORKER_PASSWORD: 'fictional-worker-password-at-least-24',
  DB_ADMIN_APP_PASSWORD: 'fictional-admin-password-at-least-24',
};
const production = {
  ...local,
  ROLE_PROVISION_ENV: 'production',
  ROLE_PROVISION_CONFIRM: 'salesmora_production',
  ROLE_PROVISION_DATABASE_URL: 'postgres://salesmora:fixture-secret@postgres.railway.internal/salesmora_production',
  RAILWAY_PROJECT_ID: 'e0865ab2-d136-4e6c-a1bd-e96af3e52e74',
  RAILWAY_ENVIRONMENT_ID: 'abfca907-f4a9-490d-91aa-79afd1ef0e2c',
  RAILWAY_SERVICE_NAME: 'roles-provision',
};

describe('guarded application role provisioning', () => {
  it('accepts explicit isolated and production targets', () => {
    expect(roleProvisionConfig(local).database).toBe('example_test');
    expect(roleProvisionConfig(production).database).toBe('salesmora_production');
  });

  it.each([
    { ROLE_PROVISION_ENV: '' },
    { ROLE_PROVISION_CONFIRM: '' },
    { ROLE_PROVISION_DATABASE_URL: 'postgres://u:p@localhost/production' },
    { ROLE_PROVISION_DATABASE_URL: 'postgres://u:p@localhost/example_test?host=other' },
    { DATABASE_URL: local.ROLE_PROVISION_DATABASE_URL },
    { DB_WEB_PASSWORD: 'short' },
    { DB_WEB_PASSWORD: 'a'.repeat(24) + '\0' },
    { DB_WEB_PASSWORD: local.DB_WORKER_PASSWORD },
    { DB_ADMIN_APP_PASSWORD: '' },
    { DB_AUDIT_WORKER_PASSWORD: 'not-allowed' },
  ])('rejects unsafe local settings without exposing secrets', overrides => {
    expect(() => roleProvisionConfig({ ...local, ...overrides })).toThrow();
    try {
      roleProvisionConfig({ ...local, ...overrides });
    } catch (error) {
      expect(String(error)).not.toContain('fixture-secret');
      expect(String(error)).not.toContain(local.DB_WEB_PASSWORD);
    }
  });

  it.each([
    { ROLE_PROVISION_CONFIRM: '' },
    { RAILWAY_PROJECT_ID: 'other' },
    { RAILWAY_ENVIRONMENT_ID: 'other' },
    { RAILWAY_SERVICE_NAME: 'other' },
    { ROLE_PROVISION_DATABASE_URL: 'postgres://salesmora:p@other.railway.internal/salesmora_production' },
    { ROLE_PROVISION_DATABASE_URL: 'postgres://other:p@postgres.railway.internal/salesmora_production' },
    { ROLE_PROVISION_DATABASE_URL: 'postgres://salesmora:p@postgres.railway.internal:5433/salesmora_production' },
    { ROLE_PROVISION_DATABASE_URL: 'postgres://salesmora:p@postgres.railway.internal/other' },
  ])('rejects mismatched production targets', overrides => {
    expect(() => roleProvisionConfig({ ...production, ...overrides })).toThrow();
  });

  it('blocks the legacy role script on production before connecting', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'db-roles.ts'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        RAILWAY_ENVIRONMENT_NAME: 'production',
        MIGRATION_DATABASE_URL: production.ROLE_PROVISION_DATABASE_URL,
      },
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Use the guarded role provisioner for production');
    expect(result.stderr).not.toContain('fixture-secret');
  });

  it('sanitizes invalid guarded CLI configuration', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'db-role-provision-cli.ts'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env: { PATH: process.env.PATH, ...local, ROLE_PROVISION_ENV: 'production' },
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Invalid role provisioning connection or target');
    expect(result.stderr).not.toContain('fixture-secret');
    expect(result.stderr).not.toContain(local.DB_WEB_PASSWORD);
  });
});
