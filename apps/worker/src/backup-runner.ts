import { createDatabase, createStorageAdapter } from '@salesmora/data';
import { backupConfiguration } from './backup-config';
import { BackupHeartbeatError, runBackupJob } from './backup-job';
import { assertReadOnlyBackupRole } from './backup-role';
import { BackupUploadError } from './backup-upload';

let stage: 'configuration' | 'database role' | 'backup' = 'configuration';
let configuration: ReturnType<typeof backupConfiguration> | undefined;
let db: ReturnType<typeof createDatabase> | undefined;
let source: ReturnType<typeof createStorageAdapter> | undefined;
let destination: ReturnType<typeof createStorageAdapter> | undefined;

try {
  configuration = backupConfiguration(process.env);
  db = createDatabase(configuration.databaseUrl);
  source = createStorageAdapter(configuration.source);
  destination = createStorageAdapter(configuration.destination);
  if (configuration.environment === 'production') {
    stage = 'database role';
    await assertReadOnlyBackupRole(db);
  }
  stage = 'backup';
  const result = await runBackupJob({
    db,
    connection: configuration.databaseUrl,
    source,
    destination,
    backupKey: configuration.backupKey,
    backupKeyId: configuration.backupKeyId,
    fileMasterKey: configuration.fileMasterKey,
    heartbeatUrl: configuration.heartbeatUrl,
  });
  console.log(JSON.stringify({ event: 'backup.completed', ...result }));
} catch (error) {
  if (error instanceof BackupHeartbeatError) {
    console.error(JSON.stringify({ event: 'backup.heartbeat_failed', runId: error.runId }));
  } else if (error instanceof BackupUploadError) {
    console.error(JSON.stringify({
      event: 'backup.upload_failed', stage: error.stage, cleanupFailures: error.cleanupFailures,
    }));
  } else {
    console.error(JSON.stringify({
      event: 'backup.failed', stage,
      ...(stage === 'configuration' && error instanceof Error ? { reason: error.message } : {}),
    }));
  }
  process.exitCode = 1;
} finally {
  source?.close();
  destination?.close();
  await db?.destroy();
  configuration?.backupKey.fill(0);
  configuration?.fileMasterKey.fill(0);
}
