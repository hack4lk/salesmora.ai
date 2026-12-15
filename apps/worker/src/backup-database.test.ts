import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { createStreamingFileDecryption } from '@salesmora/data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeEncryptedDatabaseDump } from './backup-database';

const directories: string[] = [];
const key = Buffer.alloc(32, 7);
const connection = 'postgresql://backup:fictional%21@localhost:5432/fixture_test';
const snapshotId = '00000003-0000001A-1';

function installDump(script: string) {
  const directory = mkdtempSync(join(tmpdir(), 'salesmora-backup-test-'));
  directories.push(directory);
  writeFileSync(join(directory, 'pg_dump'), `#!/bin/sh\n${script}\n`, { mode: 0o700 });
  vi.stubEnv('PATH', directory);
}

function destination() {
  const chunks: Buffer[] = [];
  return {
    chunks,
    stream: new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(Buffer.from(chunk));
        callback();
      },
    }),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) {
    unlinkSync(join(directory, 'pg_dump'));
    rmdirSync(directory);
  }
});

describe('encrypted database backup', () => {
  it('encrypts the dump and keeps database credentials out of arguments and inherited PG settings', async () => {
    installDump(`
      [ "$1" = "--format=custom" ] && [ "$2" = "--snapshot" ] &&
      [ "$3" = "${snapshotId}" ] && [ "$#" = 3 ] &&
      [ "$PGHOST" = localhost ] && [ "$PGPORT" = 5432 ] &&
      [ "$PGUSER" = backup ] && [ "$PGPASSWORD" = 'fictional!' ] &&
      [ "$PGDATABASE" = fixture_test ] && [ -z "$PGOPTIONS" ] || exit 9
      printf 'fictional database archive'
    `);
    vi.stubEnv('PGOPTIONS', 'unexpected-inherited-setting');
    const output = destination();
    const envelope = await writeEncryptedDatabaseDump({
      connection, snapshotId, backupKey: key, destination: output.stream,
    });
    const ciphertext = Buffer.concat(output.chunks);
    expect(ciphertext.includes('fictional database archive')).toBe(false);
    const decipher = createStreamingFileDecryption(
      key,
      Buffer.from(envelope.encryptedDekB64, 'base64'),
      Buffer.from(envelope.fileIvB64, 'base64'),
      Buffer.from(envelope.fileAuthTagB64, 'base64'),
    );
    expect(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString())
      .toBe('fictional database archive');
  });

  it('fails when pg_dump exits unsuccessfully even if it produced output', async () => {
    installDump("printf 'partial archive'; exit 3");
    const output = destination();
    await expect(writeEncryptedDatabaseDump({
      connection, snapshotId, backupKey: key, destination: output.stream,
    })).rejects.toThrow('pg_dump failed with exit code 3');
  });

  it('fails when the destination cannot accept the encrypted stream', async () => {
    installDump("printf 'archive'");
    const stream = new Writable({ write(_chunk, _encoding, callback) { callback(new Error('storage failed')); } });
    await expect(writeEncryptedDatabaseDump({
      connection, snapshotId, backupKey: key, destination: stream,
    })).rejects.toThrow('Failed to stream encrypted database backup');
  });

  it('fails on pg_dump warnings without exposing diagnostic contents', async () => {
    installDump("printf 'archive'; printf 'sensitive diagnostic' >&2");
    const output = destination();
    await expect(writeEncryptedDatabaseDump({
      connection, snapshotId, backupKey: key, destination: output.stream,
    })).rejects.toThrow('pg_dump reported diagnostics');
  });

  it('rejects unsupported connection options without exposing credentials', async () => {
    const output = destination();
    await expect(writeEncryptedDatabaseDump({
      connection: `${connection}?unknown=secret`, snapshotId, backupKey: key, destination: output.stream,
    })).rejects.toThrow('Unsupported backup database connection option');
  });
});
