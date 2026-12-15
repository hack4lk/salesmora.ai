import { spawnSync } from 'node:child_process';
import { createRailwayContext, project } from 'railway/iac';
import { describe, expect, it } from 'vitest';
import production from './production';

describe('production Railway infrastructure', () => {
  it('refuses to target staging', () => {
    expect(() => production(createRailwayContext({ environmentName: 'staging' }), project))
      .toThrow('restricted to production');
  });

  it('requires the Gmail worker to select only Gmail tasks', async () => {
    const definition = await production(createRailwayContext({ environmentName: 'production' }), project);
    const worker = definition.resources?.flat().find(resource => resource.type === 'service' && resource.name === 'gmail-worker');
    if (!worker || worker.type !== 'service' || !worker.deploy?.startCommand) throw Error('Gmail worker command is missing');

    for (const tasks of [undefined, 'all', 'retention']) {
      const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, NODE_OPTIONS: '--not-a-real-flag' };
      if (tasks) env.WORKER_TASKS = tasks;
      const result = spawnSync('sh', ['-c', worker.deploy.startCommand], { encoding: 'utf8', env });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('gmail-worker requires WORKER_TASKS=gmail');
    }

    const result = spawnSync('sh', ['-c', worker.deploy.startCommand], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, NODE_OPTIONS: '--not-a-real-flag', WORKER_TASKS: 'gmail' },
    });
    expect(result.stderr).toContain('--not-a-real-flag is not allowed in NODE_OPTIONS');
  });

  it('schedules one backup replica without automatic restarts', async () => {
    const definition = await production(createRailwayContext({ environmentName: 'production' }), project);
    const backup = definition.resources?.flat().find(resource => resource.type === 'service' && resource.name === 'backup');
    if (!backup || backup.type !== 'service') throw Error('Backup service is missing');

    expect(backup.deploy?.cronSchedule).toBe('0 8 * * *');
    expect(backup.deploy?.restartPolicyType).toBe('NEVER');
    expect(backup.deploy?.multiRegionConfig?.['us-east4-eqdc4a']?.numReplicas).toBe(1);
  });
});
