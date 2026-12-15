import pg from 'pg';
import { createDatabase } from './database';
import {
  ADMIN_APP_ROLE,
  AUDIT_VERIFIER_ROLE,
  AUDIT_WORKER_ROLE,
  RUNTIME_GROUP,
  RUNTIME_LOGIN_ROLES,
  applyAdminAuditGrants,
  applyAdminIdentityGrants,
  applyAdminRuntimeFeatureFlagGrants,
  applyAdminRuntimeSettingsGrants,
  applyAuditWorkerGrants,
  applyRuntimeGrants,
} from './runtime-roles';

interface RoleProvisionConfig {
  environment: 'local-test' | 'production';
  connection: string;
  database: string;
  passwords: { web: string; worker: string; admin: string };
}

export function roleProvisionConfig(env: NodeJS.ProcessEnv): RoleProvisionConfig {
  const environment = env.ROLE_PROVISION_ENV;
  if (environment !== 'local-test' && environment !== 'production') {
    throw new Error('Role provisioning requires an explicit target');
  }
  const connection = env.ROLE_PROVISION_DATABASE_URL;
  if (!connection || connection === env.DATABASE_URL) {
    throw new Error('A separate role provisioning connection is required');
  }
  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new Error('Invalid role provisioning connection');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.username || !url.password || url.search || url.hash ||
    (environment === 'local-test' && (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      !/^\/[a-z0-9_]+_test$/.test(url.pathname) ||
      env.ROLE_PROVISION_CONFIRM !== 'isolated_test_cluster'
    )) ||
    (environment === 'production' && (
      url.hostname !== 'postgres.railway.internal' || url.username !== 'salesmora' ||
      (url.port !== '' && url.port !== '5432') || url.pathname !== '/salesmora_production' ||
      env.ROLE_PROVISION_CONFIRM !== 'salesmora_production' ||
      env.RAILWAY_PROJECT_ID !== 'e0865ab2-d136-4e6c-a1bd-e96af3e52e74' ||
      env.RAILWAY_ENVIRONMENT_ID !== 'abfca907-f4a9-490d-91aa-79afd1ef0e2c' ||
      env.RAILWAY_SERVICE_NAME !== 'roles-provision'
    ))
  ) throw new Error('Invalid role provisioning connection or target');

  const web = env.DB_WEB_PASSWORD;
  const worker = env.DB_WORKER_PASSWORD;
  const admin = env.DB_ADMIN_APP_PASSWORD;
  if (
    !web || !worker || !admin ||
    [web, worker, admin].some(value => value.length < 24 || value.length > 1024 || value.includes('\0')) ||
    new Set([web, worker, admin]).size !== 3 ||
    env.DB_AUDIT_WORKER_PASSWORD || env.DB_AUDIT_VERIFIER_PASSWORD
  ) throw new Error('Three distinct role passwords are required; audit roles are not supported');
  return { environment, connection, database: url.pathname.slice(1), passwords: { web, worker, admin } };
}

export async function provisionDatabaseRoles(env: NodeJS.ProcessEnv): Promise<void> {
  const config = roleProvisionConfig(env);
  const db = createDatabase(config.connection);
  let stage = 'connecting';
  try {
    await db.transaction(async trx => {
      stage = 'checking target';
      const { rows } = await trx.raw<{ rows: { database: string; owner: string }[] }>(
        'SELECT current_database() AS database, current_user AS owner',
      );
      if (rows.length !== 1 || rows[0].database !== config.database ||
        (config.environment === 'production' && rows[0].owner !== 'salesmora')) {
        throw new Error('Unexpected database target');
      }
      stage = 'protecting credentials from statement logging';
      await trx.raw("SET LOCAL log_statement = 'none'");
      await trx.raw('SET LOCAL log_duration = off');
      await trx.raw("SET LOCAL log_min_duration_statement = '-1'");
      await trx.raw("SET LOCAL log_min_error_statement = 'panic'");
      stage = 'checking existing roles';
      const names = [
        RUNTIME_GROUP, RUNTIME_LOGIN_ROLES.web, RUNTIME_LOGIN_ROLES.worker, ADMIN_APP_ROLE,
        AUDIT_WORKER_ROLE, AUDIT_VERIFIER_ROLE,
      ];
      const existing = await trx('pg_roles').whereIn('rolname', names).select('rolname');
      if (existing.length) throw new Error('Application role already exists');

      stage = 'creating roles';
      // Use the transaction's driver connection so Knex cannot rewrite password literals.
      const client: pg.Client = await trx.client.acquireConnection();
      await client.query(`CREATE ROLE ${pg.escapeIdentifier(RUNTIME_GROUP)} NOLOGIN`);
      const roles = [
        { name: RUNTIME_LOGIN_ROLES.web, password: config.passwords.web, inherit: true },
        { name: RUNTIME_LOGIN_ROLES.worker, password: config.passwords.worker, inherit: true },
        { name: ADMIN_APP_ROLE, password: config.passwords.admin, inherit: false },
      ];
      for (const role of roles) {
        const name = pg.escapeIdentifier(role.name);
        await client.query(
          `CREATE ROLE ${name} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS ${role.inherit ? 'INHERIT' : 'NOINHERIT'} PASSWORD ${pg.escapeLiteral(role.password)}`,
        );
        if (role.inherit) await client.query(`GRANT ${pg.escapeIdentifier(RUNTIME_GROUP)} TO ${name}`);
        await client.query(`GRANT CONNECT ON DATABASE ${pg.escapeIdentifier(config.database)} TO ${name}`);
      }
      stage = 'applying grants';
      await applyRuntimeGrants(trx);
      await applyAdminIdentityGrants(trx);
      await applyAdminRuntimeFeatureFlagGrants(trx);
      await applyAdminRuntimeSettingsGrants(trx);
      await applyAdminAuditGrants(trx);
      await applyAuditWorkerGrants(trx);
      stage = 'committing';
    });
  } catch {
    throw new Error(`Database role provisioning failed while ${stage}; inspect the target state before retrying`);
  } finally {
    try {
      await db.destroy();
    } catch {
      throw new Error('Database role connection cleanup failed; inspect the target state before retrying');
    }
  }
}
