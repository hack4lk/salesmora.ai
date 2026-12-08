import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { effectiveWorkspacePlan, getWorkspacePlan } from '@salesmora/domain';
import { AuthorizationAccessError, withWorkspaceAuthorization, type WorkspaceIdentity } from '../authorization/store';
import { withoutSuspendedWorkspaces } from '../accounts/workspace-hold';
import { encryptFile, decryptFile, generateDataEncryptionKey, generateFileId, serializeDekEnvelope, deserializeDekEnvelope, serializeFileCiphertext, deserializeFileCiphertext } from './encryption';
import { StorageAdapter } from './storage-adapter';

// Use the contracts types which are more complete
type AuthorizationContext = { userId: string; workspaceId: string; permissions: Record<string, { allowed: boolean }> };
type PermissionId = string;

export class FileStorageError extends Error {}
export class FileNotFoundError extends FileStorageError {}
export class QuotaExceededError extends FileStorageError {}
export class UnauthorizedFileAccessError extends AuthorizationAccessError {}

const ALLOWED_MIME_TYPES = [
  'text/plain',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

interface FileRow {
  id: string;
  workspaceId: string;
  entityType: string;
  entityId: string;
  uploadedByUserId: string;
  name: string;
  mimeType: string;
  sizeBytes: bigint;
  status: 'uploading' | 'ready' | 'failed';
  failureReason: string | null;
  storageKey: string;
  thumbnailStorageKey: string | null;
  encryptedDekB64: string;
  categoryTag: string | null;
  caption: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface FileRecord {
  id: string;
  workspaceId: string;
  entityType: string;
  entityId: string;
  uploadedByUserId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  status: 'uploading' | 'ready' | 'failed';
  failureReason: string | null;
  categoryTag: string | null;
  caption: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UploadFileInput {
  entityType: string;
  entityId: string;
  name: string;
  mimeType: string;
  data: Buffer;
  categoryTag?: string;
  caption?: string;
}

export interface StorageUsage {
  usedBytes: number;
  quotaBytes: number;
  percentUsed: number;
}

export async function readStorageUsage(db: Knex | Knex.Transaction, workspaceId: string): Promise<StorageUsage> {
  const row = await db('workspaces as w')
    .leftJoin('workspaceSubscriptions as s', 's.workspaceId', 'w.id')
    .where('w.id', workspaceId)
    .first('w.planOverride', 'w.planOverrideEndsAt', 's.plan', 's.status', 's.paidThrough', 's.recoveryUntil',
      db.raw('statement_timestamp() AS now'),
      db.raw(`(SELECT COALESCE(SUM(f."sizeBytes" + COALESCE(f."thumbnailSizeBytes", 0)), 0)
        FROM files f WHERE f."workspaceId" = w.id AND f."deletedAt" IS NULL) AS "usedBytes"`));
  if (!row) throw new FileStorageError('Workspace unavailable');
  const usedBytes = Number(row.usedBytes);
  if (!Number.isSafeInteger(usedBytes) || usedBytes < 0) throw new FileStorageError('Invalid workspace storage usage');
  const quotaBytes = getWorkspacePlan(effectiveWorkspacePlan(row, row, new Date(row.now)).plan).limits.storageBytes;
  return { usedBytes, quotaBytes, percentUsed: Math.round((usedBytes / quotaBytes) * 100) };
}

async function lockStorageWorkspace(trx: Knex.Transaction, workspaceId: string): Promise<void> {
  const workspace = await trx('workspaces').where({ id: workspaceId }).forUpdate().first('id');
  if (!workspace) throw new FileStorageError('Workspace unavailable');
}

async function saveStorageUsage(trx: Knex.Transaction, workspaceId: string, usage: StorageUsage): Promise<void> {
  await trx('workspaceStorageUsage').insert({
    workspaceId, usedBytes: usage.usedBytes, quotaBytes: usage.quotaBytes, lastReconciled: trx.fn.now(),
  }).onConflict('workspaceId').merge({
    usedBytes: usage.usedBytes, quotaBytes: usage.quotaBytes, lastReconciled: trx.fn.now(), updatedAt: trx.fn.now(),
  });
}

function dto(row: FileRow): FileRecord {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    entityType: row.entityType,
    entityId: row.entityId,
    uploadedByUserId: row.uploadedByUserId,
    name: row.name,
    mimeType: row.mimeType,
    sizeBytes: Number(row.sizeBytes),
    status: row.status,
    failureReason: row.failureReason,
    categoryTag: row.categoryTag,
    caption: row.caption,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class FileStore {
  constructor(private db: Knex, private storage: StorageAdapter) {}

  async uploadFile(
    context: AuthorizationContext,
    input: UploadFileInput,
  ): Promise<FileRecord> {
    return await this.db.transaction(async (trx) => {
      // Validate file
      if (!ALLOWED_MIME_TYPES.includes(input.mimeType)) {
        throw new FileStorageError(`File type ${input.mimeType} is not allowed`);
      }

      if (input.data.length > MAX_FILE_SIZE) {
        throw new FileStorageError(`File size exceeds 10 MB limit`);
      }

      await lockStorageWorkspace(trx, context.workspaceId);
      const usage = await this.getStorageUsage(trx, context.workspaceId);
      const newUsedBytes = usage.usedBytes + input.data.length;
      if (newUsedBytes > usage.quotaBytes) {
        throw new QuotaExceededError('Workspace storage quota exceeded. Remove files or ask the owner to upgrade.');
      }

      // Generate file ID and encryption key
      const fileId = generateFileId();
      const dek = generateDataEncryptionKey();

      // Encrypt the file
      const envelope = encryptFile(input.data, dek);
      const storedDekEnvelope = serializeDekEnvelope(envelope);
      const storedCiphertext = serializeFileCiphertext(envelope);
      const encryptedDekB64 = storedDekEnvelope.toString('base64');

      // Upload to storage
      const storageKey = `${context.workspaceId}/${fileId}`;
      await this.storage.put(storageKey, {
        data: storedCiphertext,
        contentType: 'application/octet-stream',
        metadata: {
          workspaceId: context.workspaceId,
          fileId: fileId,
        },
      });

      // Create file record
      const file: FileRow = {
        id: fileId,
        workspaceId: context.workspaceId,
        entityType: input.entityType,
        entityId: input.entityId,
        uploadedByUserId: context.userId,
        name: input.name,
        mimeType: input.mimeType,
        sizeBytes: BigInt(input.data.length),
        status: 'uploading',
        failureReason: null,
        storageKey: storageKey,
        thumbnailStorageKey: null,
        encryptedDekB64: encryptedDekB64,
        categoryTag: input.categoryTag ?? null,
        caption: input.caption ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      };

      await trx('files').insert(file);

      // Record event
      await trx('fileEvents').insert({
        id: randomUUID(),
        fileId: fileId,
        workspaceId: context.workspaceId,
        actorId: context.userId,
        eventType: 'created',
        metadata: { name: input.name, sizeBytes: input.data.length },
        createdAt: new Date(),
      });

      // Update usage
      await saveStorageUsage(trx, context.workspaceId, { ...usage, usedBytes: newUsedBytes });

      return dto(file);
    });
  }

  async downloadFile(
    context: AuthorizationContext,
    fileId: string,
  ): Promise<Buffer> {
    return await this.db.transaction(async (trx) => {
      // Get file record
      const row = (await trx('files')
        .where({ id: fileId, workspaceId: context.workspaceId, deletedAt: null })
        .first()) as FileRow | undefined;

      if (!row) {
        throw new FileNotFoundError('File not found');
      }

      // Check file is ready
      if (row.status !== 'ready') {
        throw new FileStorageError(`Cannot download file in ${row.status} status`);
      }

      // Retrieve from storage
      const encryptedData = await this.storage.get(row.storageKey);
      const { fileIv, fileAuthTag, ciphertext } = deserializeFileCiphertext(encryptedData);
      const { dekIv, dekAuthTag, encryptedDek } = deserializeDekEnvelope(Buffer.from(row.encryptedDekB64, 'base64'));

      const envelope = {
        dekIv,
        dekAuthTag,
        encryptedDek,
        fileIv,
        fileAuthTag,
        ciphertext,
      };

      const result = decryptFile(envelope);

      // Record download event
      await trx('fileEvents').insert({
        id: randomUUID(),
        fileId: fileId,
        workspaceId: context.workspaceId,
        actorId: context.userId,
        eventType: 'downloaded',
        metadata: { ipAddress: null },
        createdAt: new Date(),
      });

      return result.plaintext;
    });
  }

  async removeFile(
    context: AuthorizationContext,
    fileId: string,
  ): Promise<void> {
    return await this.db.transaction(async (trx) => {
      await lockStorageWorkspace(trx, context.workspaceId);
      // Get file record
      const row = (await trx('files')
        .where({ id: fileId, workspaceId: context.workspaceId, deletedAt: null })
        .forUpdate()
        .first()) as FileRow | undefined;

      if (!row) {
        throw new FileNotFoundError('File not found');
      }

      if (row.entityType === 'estimate-business-profile-logo' && row.categoryTag === 'saved') {
        throw new FileStorageError('Saved business logos are retained for issued documents.');
      }

      // Mark as deleted (tombstone)
      await trx('files').where({ id: fileId }).update({ deletedAt: new Date() });

      // Delete from storage
      for (const key of [row.storageKey, row.thumbnailStorageKey]) {
        if (!key) continue;
        try {
          await this.storage.delete(key);
        } catch {
          console.error(`Failed to delete file ${fileId} from storage`);
        }
      }

      // Record event
      await trx('fileEvents').insert({
        id: randomUUID(),
        fileId: fileId,
        workspaceId: context.workspaceId,
        actorId: context.userId,
        eventType: 'removed',
        metadata: { name: row.name },
        createdAt: new Date(),
      });

      await saveStorageUsage(trx, context.workspaceId, await this.getStorageUsage(trx, context.workspaceId));
    });
  }

  async listEntityFiles(
    context: AuthorizationContext,
    entityType: string,
    entityId: string,
  ): Promise<FileRecord[]> {
    const rows = (await this.db('files')
      .where({
        workspaceId: context.workspaceId,
        entityType,
        entityId,
        deletedAt: null,
      })
      .orderBy('createdAt', 'desc')) as FileRow[];

    return rows.map(dto);
  }

  async getStorageUsage(trx: Knex | Knex.Transaction, workspaceId: string): Promise<StorageUsage> {
    return readStorageUsage(trx, workspaceId);
  }

  async markFileReady(trx: Knex.Transaction, fileId: string): Promise<void> {
    await trx('files').where({ id: fileId }).update({
      status: 'ready',
      updatedAt: new Date(),
    });
  }

  async markFileFailed(trx: Knex.Transaction, fileId: string, reason: string): Promise<void> {
    await trx('files').where({ id: fileId }).update({
      status: 'failed',
      failureReason: reason,
      updatedAt: new Date(),
    });
  }

  /**
   * Store a thumbnail for a file (called by worker).
   * Encrypts the thumbnail the same way as the main file.
   */
  async storeThumbnail(
    trx: Knex.Transaction,
    fileId: string,
    thumbnailBytes: Buffer,
  ): Promise<boolean> {
    const initial = await trx('files').where({ id: fileId }).first<{ workspaceId: string }>('workspaceId');
    if (!initial) throw new FileNotFoundError(`File ${fileId} not found`);
    await lockStorageWorkspace(trx, initial.workspaceId);
    const file = await trx('files')
      .where({ id: fileId })
      .whereNull('deletedAt')
      .forUpdate()
      .first<{ storageKey: string; workspaceId: string; thumbnailSizeBytes: string | null }>();

    if (!file) {
      throw new FileNotFoundError(`File ${fileId} not found`);
    }
    const usage = await this.getStorageUsage(trx, file.workspaceId);
    const newUsedBytes = usage.usedBytes - Number(file.thumbnailSizeBytes ?? 0) + thumbnailBytes.length;
    if (newUsedBytes > usage.quotaBytes) return false;

    // Generate storage key and encryption key for thumbnail
    const thumbnailKey = `${file.storageKey}-thumbnail`;
    const envelope = encryptFile(thumbnailBytes);
    const { dekIv, dekAuthTag, encryptedDek } = envelope;

    // Store encrypted thumbnail in S3
    const serialized = serializeFileCiphertext(envelope);
    await this.storage.put(thumbnailKey, { data: serialized });

    // Update file record with thumbnail metadata
    const dekEnvelopeBuffer = serializeDekEnvelope(envelope);
    await trx('files').where({ id: fileId }).update({
      thumbnailStorageKey: thumbnailKey,
      thumbnailEncryptedDekB64: dekEnvelopeBuffer.toString('base64'),
      thumbnailSizeBytes: BigInt(thumbnailBytes.length),
      updatedAt: new Date(),
    });
    await saveStorageUsage(trx, file.workspaceId, { ...usage, usedBytes: newUsedBytes });
    return true;
  }

  /**
   * Store the original HEIC when it has been converted to JPEG.
   * The main file record is now JPEG; this stores the original HEIC for reference.
   */
  async storeHeicOriginal(
    trx: Knex.Transaction,
    fileId: string,
    heicBytes: Buffer,
  ): Promise<void> {
    const file = (await trx('files')
      .where({ id: fileId })
      .first()) as FileRow | undefined;

    if (!file) {
      throw new FileNotFoundError(`File ${fileId} not found`);
    }

    // Generate storage key and encryption key for HEIC original
    const heicKey = `${file.storageKey}-heic-original`;
    const envelope = encryptFile(heicBytes);

    // Store encrypted HEIC in S3
    const serialized = serializeFileCiphertext(envelope);
    await this.storage.put(heicKey, { data: serialized });

    // Update file record with HEIC original metadata
    const dekEnvelopeBuffer = serializeDekEnvelope(envelope);
    await trx('files').where({ id: fileId }).update({
      heicOriginalStorageKey: heicKey,
      heicOriginalEncryptedDekB64: dekEnvelopeBuffer.toString('base64'),
      updatedAt: new Date(),
    });
  }

  /**
   * Get a file record for processing (used by worker).
   */
  async getFileForProcessing(fileId: string): Promise<FileRow | null> {
    const row = (await withoutSuspendedWorkspaces(this.db('files'), 'files.workspaceId')
      .where({ id: fileId })
      .first()) as FileRow | undefined;

    return row || null;
  }

  /**
   * Get files in uploading/scanning status for processing (used by orphan sweeper).
   */
  async getFilesForProcessing(
    statuses: ('uploading')[],
    limit: number = 100,
  ): Promise<FileRow[]> {
    return (await withoutSuspendedWorkspaces(this.db('files'), 'files.workspaceId')
      .whereIn('status', statuses)
      .orderBy('createdAt', 'asc')
      .limit(limit)) as FileRow[];
  }
}

export async function createFileStore(
  db: Knex,
  storage: StorageAdapter,
): Promise<FileStore> {
  return new FileStore(db, storage);
}
