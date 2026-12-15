import { Readable } from 'node:stream';
import { createDatabase } from '@salesmora/data';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { runBackupJob } from './backup-job';
import { uploadBackup } from './backup-upload';

vi.mock('./backup-upload', () => ({ uploadBackup: vi.fn() }));
vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn().mockResolvedValue(undefined) }));

const db = createDatabase('postgres://fixture:fixture@localhost/fixture_test');
const store = {
  getStream: async () => Readable.from([]),
  putStream: async () => {},
  delete: async () => {},
};
const input = {
  db,
  connection: 'postgres://fixture:fixture@localhost/fixture_test',
  source: store,
  destination: store,
  backupKey: Buffer.alloc(32, 1),
  fileMasterKey: Buffer.alloc(32, 2),
  backupKeyId: 'v1',
  heartbeatUrl: 'https://hc-ping.com/01234567-89ab-cdef-0123-456789abcdef',
};
const result = { runId: 'fictional-run', fileCount: 1 };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
afterAll(async () => db.destroy());

describe('monitored backup job', () => {
  it('sends an empty success heartbeat only after the backup completes', async () => {
    let completed = false;
    vi.mocked(uploadBackup).mockImplementation(async () => {
      completed = true;
      return result;
    });
    const request = vi.fn(async (_url: URL, options: RequestInit) => {
      expect(completed).toBe(true);
      expect(options.method).toBe('POST');
      expect(options.body).toBeUndefined();
      expect(options.redirect).toBe('error');
      return new Response(null, { status: 200 });
    });
    vi.stubGlobal('fetch', request);
    await expect(runBackupJob(input)).resolves.toEqual(result);
    expect(request).toHaveBeenCalledOnce();
  });

  it('does not send a success heartbeat when backup creation fails', async () => {
    vi.mocked(uploadBackup).mockRejectedValue(new Error('Backup file copy failed'));
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    await expect(runBackupJob(input)).rejects.toThrow('Backup file copy failed');
    expect(request).not.toHaveBeenCalled();
  });

  it('retries heartbeat failures without rerunning the backup', async () => {
    vi.mocked(uploadBackup).mockResolvedValue(result);
    const request = vi.fn()
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal('fetch', request);
    await expect(runBackupJob(input)).resolves.toEqual(result);
    expect(request).toHaveBeenCalledTimes(3);
    expect(uploadBackup).toHaveBeenCalledOnce();
  });

  it('reports a heartbeat failure separately from the completed backup', async () => {
    vi.mocked(uploadBackup).mockResolvedValue(result);
    const request = vi.fn().mockRejectedValue(new Error('secret URL should not be logged'));
    vi.stubGlobal('fetch', request);
    await expect(runBackupJob(input)).rejects.toMatchObject({
      name: 'BackupHeartbeatError', runId: result.runId,
      message: 'Backup completed, but its monitoring heartbeat failed',
    });
    expect(request).toHaveBeenCalledTimes(3);
    expect(uploadBackup).toHaveBeenCalledOnce();
  });

  it.each([
    'https://example.com/01234567-89ab-cdef-0123-456789abcdef',
    'http://hc-ping.com/01234567-89ab-cdef-0123-456789abcdef',
    `${input.heartbeatUrl}/fail`,
    `${input.heartbeatUrl}?secret=value`,
  ])('rejects unsafe heartbeat URLs before starting a backup', async heartbeatUrl => {
    await expect(runBackupJob({ ...input, heartbeatUrl })).rejects.toThrow('Invalid backup heartbeat URL');
    expect(uploadBackup).not.toHaveBeenCalled();
  });

  it('rejects reuse of the file master key for backup encryption', async () => {
    await expect(runBackupJob({ ...input, backupKey: input.fileMasterKey }))
      .rejects.toThrow('Backup and file master keys must be distinct');
    expect(uploadBackup).not.toHaveBeenCalled();
  });
});
