import { afterEach, describe, expect, it, vi } from 'vitest';
import { productionConfiguration, workerConfiguration } from './config';
const env = { DATABASE_URL: 'postgresql://fictional:fictional@db.internal/salesmora', REDIS_URL: 'rediss://worker:fictional%21@redis.example.test:6380/2', WORKER_QUEUE_NAME: 'salesmora-staging-help' };
describe('production worker configuration', () => {
  it('uses explicit services, separate queue, Redis authentication and TLS', () => {
    expect(productionConfiguration(env)).toMatchObject({ databaseURL: env.DATABASE_URL, queueName: env.WORKER_QUEUE_NAME, tasks: 'all', connection: { host: 'redis.example.test', port: 6380, username: 'worker', password: 'fictional!', db: 2, tls: { servername: 'redis.example.test' } } });
  });

  describe('local invoice worker configuration', () => {
    afterEach(() => vi.unstubAllEnvs());

    it('uses the worker role and refuses missing credentials', () => {
      vi.stubEnv('NODE_ENV', 'development');
      vi.stubEnv('DATABASE_URL', 'postgres://web:fixture@127.0.0.1:55432/salesmora');
      vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:56379');
      vi.stubEnv('WORKER_TASKS', 'invoice');
      vi.stubEnv('DB_WORKER_PASSWORD', '');
      expect(() => workerConfiguration()).toThrow('DB_WORKER_PASSWORD');
      vi.stubEnv('DB_WORKER_PASSWORD', 'fictional');
      const config = workerConfiguration();
      expect(config.tasks).toBe('invoice');
      expect(new URL(config.databaseURL).username).toBe('salesmora_worker');
      expect(new URL(config.databaseURL).password).toBe('fictional');
    });
  });
  it('supports private plaintext Redis and retention without embedding credentials', () => {
    expect(productionConfiguration({ ...env, REDIS_URL: 'redis://redis.internal:6379', WORKER_TASKS: 'retention' })).toMatchObject({ tasks: 'retention', connection: { host: 'redis.internal', db: 0 } });
  });
  it.each([
    { DATABASE_URL: '' }, { DATABASE_URL: 'https://db.example.test/db' }, { DATABASE_URL: 'postgres://db.internal/salesmora_test' },
    { REDIS_URL: '' }, { REDIS_URL: 'https://redis.internal' }, { REDIS_URL: 'redis://redis.internal/1?tls=false' },
    { REDIS_URL: 'redis://redis.internal/not-a-db' }, { WORKER_QUEUE_NAME: '' }, { WORKER_QUEUE_NAME: 'help-ingestion-test' },
    { WORKER_QUEUE_NAME: 'help-ingestion-development' }, { WORKER_QUEUE_NAME: 'queue:unsafe' }, { WORKER_TASKS: 'unknown' },
  ])('fails closed on invalid or implicit production settings %j', overrides => {
    expect(() => productionConfiguration({ ...env, ...overrides })).toThrow();
  });
  it('never accepts local test mode', () => expect(() => productionConfiguration(env, ['--test'])).toThrow('test mode'));
  it('rejects the isolated local invoice worker in production', () => {
    expect(() => productionConfiguration({ ...env, WORKER_TASKS: 'invoice' })).toThrow('local development only');
  });
  it('does not reveal malformed secrets in configuration errors', () => {
    expect(() => productionConfiguration({ ...env, REDIS_URL: 'fictional-secret-not-a-url' })).toThrow('Invalid worker service configuration');
  });
});
