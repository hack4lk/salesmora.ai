export type KnowledgeEnvironment = 'staging' | 'production';

const environments = {
  staging: { id: '41e4f7c2-f517-49ed-9c8e-6b654b926982', database: '/salesmora_staging' },
  production: { id: 'abfca907-f4a9-490d-91aa-79afd1ef0e2c', database: '/salesmora_production' },
} as const;

/** Publishing requires both explicit operator intent and the matching private worker target. */
export function publicationTarget(env: NodeJS.ProcessEnv, environment: KnowledgeEnvironment) {
  const target = environments[environment];
  if (env.NODE_ENV !== 'production'
    || env.RAILWAY_PROJECT_ID !== 'e0865ab2-d136-4e6c-a1bd-e96af3e52e74'
    || env.RAILWAY_ENVIRONMENT_ID !== target.id
    || env.RAILWAY_SERVICE_ID !== '6a92c5f4-6cad-4a68-9059-f3dc1297c4b0'
    || env.RAILWAY_ENVIRONMENT_NAME !== environment
    || ['SALESMORA_TEST_SERVER', 'CHAT_TEST_PROVIDER', 'SALESMORA_PROXY_TEST', 'SALESMORA_LIVE_EVAL', 'TEST_DATABASE_URL'].some(key => Boolean(env[key]))) {
    throw Error(`Publisher requires the approved Railway ${environment} worker.`);
  }
  const value = env.DATABASE_URL;
  try {
    const database = new URL(value ?? '');
    if (!['postgres:', 'postgresql:'].includes(database.protocol)
      || database.hostname !== 'postgres.railway.internal'
      || database.pathname !== target.database || database.hash
      || (database.port && database.port !== '5432')) throw Error();
  } catch { throw Error(`Publisher requires the private ${environment} database.`); }
  if (!value) throw Error(`Publisher requires the private ${environment} database.`);
  return value;
}
