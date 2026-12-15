import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

describe('backup runner', () => {
  it('fails with sanitized configuration diagnostics before contacting services', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx', 'backup-runner.ts'], {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      env: {
        PATH: process.env.PATH,
        BACKUP_ENVIRONMENT: 'production',
        BACKUP_DATABASE_URL: 'postgres://backup:fixture-password@localhost/example',
        BACKUP_HEARTBEAT_URL: 'https://hc-ping.com/fixture-secret',
      },
      encoding: 'utf8',
      timeout: 15_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(JSON.parse(result.stderr)).toEqual({
      event: 'backup.failed',
      stage: 'configuration',
      reason: 'Invalid backup database connection',
    });
    expect(result.stderr).not.toContain('fixture-password');
    expect(result.stderr).not.toContain('fixture-secret');
  });
});
