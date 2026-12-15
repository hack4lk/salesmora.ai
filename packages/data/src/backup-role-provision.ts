import pg from 'pg';

interface BackupRoleProvisionConfig {
  connection: string;
  database: string;
  role: string;
  password: string;
}

export function backupRoleProvisionConfig(env: NodeJS.ProcessEnv): BackupRoleProvisionConfig {
  const environment = env.BACKUP_PROVISION_ENV;
  if (environment !== 'local-test' && environment !== 'production') {
    throw new Error('Backup role provisioning requires an explicit target');
  }
  const connection = env.BACKUP_PROVISION_DATABASE_URL;
  if (!connection || connection === env.DATABASE_URL) {
    throw new Error('A separate backup role provisioning connection is required');
  }
  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new Error('Invalid backup role provisioning connection');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.username || !url.password || url.search || url.hash ||
    (environment === 'local-test' && (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      !/^\/[a-z0-9_]+_test$/.test(url.pathname)
    )) ||
    (environment === 'production' && (
      url.hostname !== 'postgres.railway.internal' || url.username !== 'salesmora' ||
      url.pathname !== '/salesmora_production' ||
      env.BACKUP_PROVISION_CONFIRM !== 'salesmora_production' ||
      env.RAILWAY_PROJECT_ID !== 'e0865ab2-d136-4e6c-a1bd-e96af3e52e74' ||
      env.RAILWAY_ENVIRONMENT_ID !== 'abfca907-f4a9-490d-91aa-79afd1ef0e2c' ||
      env.RAILWAY_SERVICE_NAME !== 'backup-provision'
    ))
  ) throw new Error('Invalid backup role provisioning connection or target');

  const role = env.BACKUP_PROVISION_ROLE;
  if (!role || (environment === 'local-test'
    ? !/^backup_provision_[0-9a-f]{16}$/.test(role)
    : role !== 'salesmora_backup')) {
    throw new Error('Invalid backup role name for the selected target');
  }
  const password = env.BACKUP_PROVISION_PASSWORD;
  if (!password || password.length < 24 || password.length > 1024 || password.includes('\0')) {
    throw new Error('Backup role password must be between 24 and 1024 characters');
  }
  return { connection, database: url.pathname.slice(1), role, password };
}

export async function provisionBackupRole(env: NodeJS.ProcessEnv): Promise<void> {
  const config = backupRoleProvisionConfig(env);
  const client = new pg.Client({ connectionString: config.connection });
  let stage = 'connecting';
  let connected = false;
  let transaction = false;
  try {
    await client.connect();
    connected = true;
    stage = 'checking target';
    const target = await client.query<{ database: string }>('SELECT current_database() AS database');
    if (target.rows[0]?.database !== config.database) throw new Error('Unexpected database');
    await client.query('BEGIN');
    transaction = true;
    if (env.BACKUP_PROVISION_ENV === 'production') {
      stage = 'protecting credentials from statement logging';
      await client.query("SET LOCAL log_statement = 'none'");
      await client.query('SET LOCAL log_duration = off');
      await client.query("SET LOCAL log_min_duration_statement = '-1'");
      await client.query("SET LOCAL log_min_error_statement = 'panic'");
    }
    stage = 'checking existing role';
    const existing = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [config.role]);
    if (existing.rowCount !== 0) throw new Error('Backup role already exists');
    stage = 'creating role';
    await client.query(
      `CREATE ROLE ${pg.escapeIdentifier(config.role)} LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${pg.escapeLiteral(config.password)}`,
    );
    stage = 'granting read access';
    await client.query(`GRANT pg_read_all_data TO ${pg.escapeIdentifier(config.role)}`);
    stage = 'committing';
    await client.query('COMMIT');
    transaction = false;
  } catch (error) {
    if (transaction) {
      try {
        await client.query('ROLLBACK');
      } catch {
        throw new Error(`Backup role provisioning failed while ${stage}; rollback failed`);
      }
    }
    if (stage === 'checking existing role' && error instanceof Error && error.message === 'Backup role already exists') {
      throw new Error('Backup role already exists; no changes made');
    }
    const code = error instanceof pg.DatabaseError && /^[0-9A-Z]{5}$/.test(error.code ?? '')
      ? ` (SQLSTATE ${error.code})` : '';
    throw new Error(`Backup role provisioning failed while ${stage}${code}`);
  } finally {
    if (connected) {
      try {
        await client.end();
      } catch {
        throw new Error('Backup role connection cleanup failed');
      }
    }
  }
}
