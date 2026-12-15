import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { publishKnowledge } from './publish-knowledge';

const calls = vi.hoisted(() => ({
  database: vi.fn(() => { throw Error('Preview must not connect to a database'); }),
  embedder: vi.fn(() => { throw Error('Preview must not create an embedding provider'); }),
}));
vi.mock('@salesmora/data', async importOriginal => ({
  ...await importOriginal<typeof import('@salesmora/data')>(),
  createDatabase: calls.database,
  createOpenAIEmbedder: calls.embedder,
}));
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

const environments = {
  staging: { id: '41e4f7c2-f517-49ed-9c8e-6b654b926982', database: 'salesmora_staging' },
  production: { id: 'abfca907-f4a9-490d-91aa-79afd1ef0e2c', database: 'salesmora_production' },
} as const;
function target(environment: keyof typeof environments) {
  return { NODE_ENV: 'production', RAILWAY_PROJECT_ID: 'e0865ab2-d136-4e6c-a1bd-e96af3e52e74',
    RAILWAY_ENVIRONMENT_ID: environments[environment].id, RAILWAY_ENVIRONMENT_NAME: environment,
    RAILWAY_SERVICE_ID: '6a92c5f4-6cad-4a68-9059-f3dc1297c4b0',
    DATABASE_URL: `postgresql://fictional:fictional@postgres.railway.internal:5432/${environments[environment].database}` };
}

it.each(['staging', 'production'] as const)('previews %s without credentials or database/provider work', async environment => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await publishKnowledge(environment, [], target(environment));
  expect(log).toHaveBeenCalledTimes(1);
  expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ event: 'knowledge.preview', articles: expect.any(Number), chunks: expect.any(Number) });
  expect(calls.database).not.toHaveBeenCalled();
  expect(calls.embedder).not.toHaveBeenCalled();
});

it('rejects an unreviewed production digest before mutation or provider access', async () => {
  await expect(publishKnowledge('production', ['--publish', '0'.repeat(64)], target('production'))).rejects.toThrow('Preview the corpus');
  expect(calls.database).not.toHaveBeenCalled();
  expect(calls.embedder).not.toHaveBeenCalled();
});
