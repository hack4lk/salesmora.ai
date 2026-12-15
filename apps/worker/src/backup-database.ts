import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Writable } from 'node:stream';
import { createStreamingFileEncryption } from '@salesmora/data';

export interface DatabaseBackupEnvelope {
  encryptedDekB64: string;
  fileIvB64: string;
  fileAuthTagB64: string;
  sha256: string;
  size: number;
}

function dumpEnvironment(connection: string): NodeJS.ProcessEnv {
  let url: URL;
  try {
    url = new URL(connection);
  } catch {
    throw new Error('Invalid backup database connection');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname || !url.username || !url.password || url.pathname.length < 2 || url.hash
  ) throw new Error('Invalid backup database connection');

  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    PGHOST: url.hostname.replace(/^\[|\]$/g, ''),
    PGPORT: url.port || '5432',
    PGAPPNAME: 'salesmora-backup',
  };
  try {
    env.PGUSER = decodeURIComponent(url.username);
    env.PGPASSWORD = decodeURIComponent(url.password);
    env.PGDATABASE = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error('Invalid backup database connection');
  }

  const parameters: Record<string, string> = {
    sslmode: 'PGSSLMODE',
    sslrootcert: 'PGSSLROOTCERT',
    sslcert: 'PGSSLCERT',
    sslkey: 'PGSSLKEY',
    connect_timeout: 'PGCONNECT_TIMEOUT',
  };
  const seen = new Set<string>();
  for (const [name, value] of url.searchParams) {
    const variable = parameters[name];
    if (!Object.hasOwn(parameters, name) || !value || seen.has(name)) {
      throw new Error('Unsupported backup database connection option');
    }
    seen.add(name);
    env[variable] = value;
  }
  return env;
}

export async function writeEncryptedDatabaseDump(input: {
  connection: string;
  snapshotId: string;
  backupKey: Buffer;
  destination: Writable;
}): Promise<DatabaseBackupEnvelope> {
  if (!/^[0-9a-f]+(?:-[0-9a-f]+)+$/i.test(input.snapshotId)) {
    throw new Error('Invalid backup snapshot identifier');
  }
  const env = dumpEnvironment(input.connection);
  const encryption = createStreamingFileEncryption(input.backupKey);
  const child = spawn('pg_dump', ['--format=custom', '--snapshot', input.snapshotId], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const completion = new Promise<{ code: number | null; failedToStart: boolean }>(resolve => {
    child.once('error', () => resolve({ code: null, failedToStart: true }));
    child.once('close', code => resolve({ code, failedToStart: false }));
  });
  let hasDiagnostics = false;
  child.stderr.on('data', () => { hasDiagnostics = true; });
  const hash = createHash('sha256');
  let size = 0;
  const checksum = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
      size += chunk.length;
      if (!Number.isSafeInteger(size)) {
        callback(new Error('Encrypted database backup is too large'));
        return;
      }
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(child.stdout, encryption.cipher, checksum, input.destination);
  } catch {
    child.kill('SIGTERM');
    await completion;
    throw new Error('Failed to stream encrypted database backup');
  }
  const result = await completion;
  if (result.failedToStart) throw new Error('Could not start pg_dump');
  if (result.code !== 0) throw new Error(`pg_dump failed with exit code ${result.code ?? 'unknown'}`);
  if (hasDiagnostics) throw new Error('pg_dump reported diagnostics; backup requires investigation');

  return {
    encryptedDekB64: encryption.dekEnvelope.toString('base64'),
    fileIvB64: encryption.fileIv.toString('base64'),
    fileAuthTagB64: encryption.cipher.getAuthTag().toString('base64'),
    sha256: hash.digest('hex'),
    size,
  };
}
