import { createHash, type DecipherGCM } from 'node:crypto';
import { Transform, type Readable, type TransformCallback, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createStreamingFileDecryption } from '@salesmora/data';

export async function copyVerifiedBackupFile(input: {
  source: Readable;
  destination: Writable;
  encryptedDekB64: string;
  fileMasterKey: Buffer;
}): Promise<{ sha256: string; size: number }> {
  if (input.fileMasterKey.length !== 32) throw new Error('Invalid file master key');
  const encryptedDek = Buffer.from(input.encryptedDekB64, 'base64');
  if (encryptedDek.length !== 64 || encryptedDek.toString('base64') !== input.encryptedDekB64) {
    throw new Error('Invalid encrypted file key');
  }

  const header = Buffer.alloc(32);
  const hash = createHash('sha256');
  let headerBytes = 0;
  let size = 0;
  let decipher: DecipherGCM | undefined;
  const verifier = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
      try {
        size += chunk.length;
        if (!Number.isSafeInteger(size)) throw new Error('Encrypted file is too large');
        hash.update(chunk);

        let offset = 0;
        if (headerBytes < header.length) {
          const count = Math.min(header.length - headerBytes, chunk.length);
          chunk.copy(header, headerBytes, 0, count);
          headerBytes += count;
          offset = count;
          if (headerBytes === header.length) {
            decipher = createStreamingFileDecryption(
              input.fileMasterKey, encryptedDek, header.subarray(0, 16), header.subarray(16),
            );
          }
        }
        if (decipher && offset < chunk.length) {
          const plaintext = decipher.update(chunk.subarray(offset));
          plaintext.fill(0);
        }
        callback(null, chunk);
      } catch (error) {
        callback(error instanceof Error ? error : new Error('Encrypted file verification failed'));
      }
    },
    flush(callback: TransformCallback) {
      if (!decipher) {
        callback(new Error('Encrypted file header is incomplete'));
        return;
      }
      try {
        const plaintext = decipher.final();
        plaintext.fill(0);
        callback();
      } catch {
        callback(new Error('Encrypted file authentication failed'));
      }
    },
  });

  await pipeline(input.source, verifier, input.destination);
  return { sha256: hash.digest('hex'), size };
}
