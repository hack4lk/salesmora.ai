import { createHash } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { createStreamingFileEncryption } from '@salesmora/data';
import { describe, expect, it } from 'vitest';
import { copyVerifiedBackupFile } from './backup-file';

const masterKey = Buffer.alloc(32, 7);

function encryptedFile(contents: string) {
  const encryption = createStreamingFileEncryption(masterKey);
  const ciphertext = Buffer.concat([
    encryption.cipher.update(Buffer.from(contents)),
    encryption.cipher.final(),
  ]);
  return {
    bytes: Buffer.concat([encryption.fileIv, encryption.cipher.getAuthTag(), ciphertext]),
    encryptedDekB64: encryption.dekEnvelope.toString('base64'),
  };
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

describe('encrypted backup file copy', () => {
  it('copies and authenticates the exact ciphertext, including a fragmented header', async () => {
    const file = encryptedFile('fictional file contents');
    const output = destination();
    const result = await copyVerifiedBackupFile({
      source: Readable.from([file.bytes.subarray(0, 7), file.bytes.subarray(7, 32), file.bytes.subarray(32)]),
      destination: output.stream,
      encryptedDekB64: file.encryptedDekB64,
      fileMasterKey: masterKey,
    });
    expect(Buffer.concat(output.chunks)).toEqual(file.bytes);
    expect(result).toEqual({ size: file.bytes.length, sha256: createHash('sha256').update(file.bytes).digest('hex') });
  });

  it('rejects ciphertext changed after the database snapshot', async () => {
    const file = encryptedFile('fictional file contents');
    file.bytes[file.bytes.length - 1] ^= 1;
    await expect(copyVerifiedBackupFile({
      source: Readable.from([file.bytes]),
      destination: destination().stream,
      encryptedDekB64: file.encryptedDekB64,
      fileMasterKey: masterKey,
    })).rejects.toThrow('Encrypted file authentication failed');
  });

  it('rejects truncated headers and mismatched file keys', async () => {
    const first = encryptedFile('first');
    const second = encryptedFile('second');
    await expect(copyVerifiedBackupFile({
      source: Readable.from([first.bytes.subarray(0, 31)]),
      destination: destination().stream,
      encryptedDekB64: first.encryptedDekB64,
      fileMasterKey: masterKey,
    })).rejects.toThrow('Encrypted file header is incomplete');
    await expect(copyVerifiedBackupFile({
      source: Readable.from([first.bytes]),
      destination: destination().stream,
      encryptedDekB64: second.encryptedDekB64,
      fileMasterKey: masterKey,
    })).rejects.toThrow('Encrypted file authentication failed');
  });

  it('propagates destination failures instead of reporting a verified copy', async () => {
    const file = encryptedFile('fictional');
    const output = new Writable({ write(_chunk, _encoding, callback) { callback(new Error('storage failed')); } });
    await expect(copyVerifiedBackupFile({
      source: Readable.from([file.bytes]),
      destination: output,
      encryptedDekB64: file.encryptedDekB64,
      fileMasterKey: masterKey,
    })).rejects.toThrow('storage failed');
  });
});
