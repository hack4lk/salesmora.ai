import { timingSafeEqual } from 'node:crypto';
import { uploadBackup } from './backup-upload';
import { healthcheckUrl, sendHealthcheckHeartbeat } from './healthcheck-heartbeat';

export class BackupHeartbeatError extends Error {
  constructor(readonly runId: string) {
    super('Backup completed, but its monitoring heartbeat failed');
    this.name = 'BackupHeartbeatError';
  }
}

export async function runBackupJob(
  input: Parameters<typeof uploadBackup>[0] & { heartbeatUrl: string },
): Promise<{ runId: string; fileCount: number }> {
  const url = healthcheckUrl(input.heartbeatUrl, 'Invalid backup heartbeat URL');
  if (
    input.backupKey.length === input.fileMasterKey.length &&
    timingSafeEqual(input.backupKey, input.fileMasterKey)
  ) throw new Error('Backup and file master keys must be distinct');

  const result = await uploadBackup(input);
  try {
    await sendHealthcheckHeartbeat(url);
  } catch {
    throw new BackupHeartbeatError(result.runId);
  }
  return result;
}
