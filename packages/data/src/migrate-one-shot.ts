import { createDatabase } from './database';
import { migrateFreshBaseline } from './baseline-runner';

export class OneShotMigrationError extends Error {}

export function oneShotMigrationConnection(env: NodeJS.ProcessEnv): string {
  const target = env.MIGRATION_TARGET;
  if (target !== 'local-test' && target !== 'production') {
    throw new OneShotMigrationError('MIGRATION_TARGET must be local-test or production');
  }
  const connection = env.MIGRATION_DATABASE_URL;
  if (!connection) throw new OneShotMigrationError('MIGRATION_DATABASE_URL is required');
  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new OneShotMigrationError('Invalid migration database connection');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) || !url.username || !url.password ||
    url.search || url.hash ||
    (target === 'local-test' && (
      !['localhost', '127.0.0.1', 'host.docker.internal'].includes(url.hostname) ||
      !/^\/[a-z0-9_]+_test$/.test(url.pathname)
    )) ||
    (target === 'production' && (
      url.hostname !== 'postgres.railway.internal' || url.pathname !== '/salesmora_production' ||
      env.MIGRATION_CONFIRM !== 'salesmora_production'
    ))
  ) throw new OneShotMigrationError('Invalid migration database connection or target confirmation');
  return connection;
}

export async function runOneShotMigration(env: NodeJS.ProcessEnv): Promise<void> {
  const connection = oneShotMigrationConnection(env);
  const db = createDatabase(connection);
  try {
    await migrateFreshBaseline(db);
  } catch (error) {
    const code = error instanceof Error && 'code' in error && typeof error.code === 'string'
      && /^[0-9A-Z]{5}$/.test(error.code) ? ` (SQLSTATE ${error.code})` : '';
    throw new OneShotMigrationError(`Migration execution failed${code}; inspect the target state before retrying`);
  } finally {
    try {
      await db.destroy();
    } catch {
      throw new OneShotMigrationError('Migration database connection cleanup failed; inspect the target state before retrying');
    }
  }
}
