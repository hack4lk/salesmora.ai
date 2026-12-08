import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from '@salesmora/data';

const mocks = vi.hoisted(() => ({
  createFileStore: vi.fn(),
  getFileForProcessing: vi.fn(),
  storageGet: vi.fn(),
  generateThumbnail: vi.fn(),
  isProcessableImage: vi.fn(),
  isHeic: vi.fn(),
  decryptFile: vi.fn(),
  deserializeFileCiphertext: vi.fn(),
  deserializeDekEnvelope: vi.fn(),
}));
vi.mock('@salesmora/data', () => ({
  createFileStore: mocks.createFileStore,
  createStorageAdapter: vi.fn(),
  withoutSuspendedWorkspaces: vi.fn(),
  generateThumbnail: mocks.generateThumbnail,
  convertHeicToJpeg: vi.fn(),
  isHeic: mocks.isHeic,
  isProcessableImage: mocks.isProcessableImage,
  decryptFile: mocks.decryptFile,
  deserializeFileCiphertext: mocks.deserializeFileCiphertext,
  deserializeDekEnvelope: mocks.deserializeDekEnvelope,
}));

import { processFileForStorage } from './file-processing';

describe('suspended workspace file-processing jobs', () => {
  const first = vi.fn();
  const query = {
    join: vi.fn(),
    where: vi.fn(),
    whereNotNull: vi.fn(),
    first,
  };
  const db = Object.assign(vi.fn(() => query), { transaction: vi.fn() }) as unknown as Knex;
  const storage = { get: mocks.storageGet } as never;

  beforeEach(() => {
    vi.clearAllMocks();
    query.join.mockReturnThis();
    query.where.mockReturnThis();
    query.whereNotNull.mockReturnThis();
    mocks.createFileStore.mockResolvedValue({ getFileForProcessing: mocks.getFileForProcessing });
    mocks.getFileForProcessing.mockResolvedValue(null);
  });

  it('keeps an uploaded image ready when its thumbnail exceeds the quota', async () => {
    const storeThumbnail = vi.fn().mockResolvedValue(false);
    const markFileReady = vi.fn().mockResolvedValue(undefined);
    mocks.createFileStore.mockResolvedValue({
      getFileForProcessing: vi.fn().mockResolvedValue({ storageKey: 'fixture', encryptedDekB64: 'Zml4dHVyZQ==' }),
      storeThumbnail,
      markFileReady,
    });
    mocks.storageGet.mockResolvedValue(Buffer.from('fixture'));
    mocks.deserializeFileCiphertext.mockReturnValue({});
    mocks.deserializeDekEnvelope.mockReturnValue({});
    mocks.decryptFile.mockReturnValue({ plaintext: Buffer.from('image') });
    mocks.isProcessableImage.mockResolvedValue(true);
    mocks.generateThumbnail.mockResolvedValue(Buffer.from('thumbnail'));
    mocks.isHeic.mockResolvedValue(false);
    const transaction = vi.fn(async (callback: (trx: object) => Promise<unknown>) => callback({}));
    const db = { transaction } as unknown as Knex;
    const result = await processFileForStorage(db, { get: mocks.storageGet } as never, 'file');
    expect(result).toMatchObject({ success: true, thumbnailCreated: false });
    expect(markFileReady).toHaveBeenCalledOnce();
  });

  afterEach(() => vi.restoreAllMocks());

  it('holds a selected file when its workspace was suspended before processing began', async () => {
    first.mockResolvedValue({ id: 'fixture-file' });
    const result = await processFileForStorage(db, storage, 'fixture-file');
    expect(result).toMatchObject({ success: false, held: true });
    expect(mocks.storageGet).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('reports a genuinely missing file instead of treating it as held', async () => {
    first.mockResolvedValue(undefined);
    const result = await processFileForStorage(db, storage, 'missing-file');
    expect(result).toMatchObject({ success: false, held: false, error: 'File not found' });
  });
});
