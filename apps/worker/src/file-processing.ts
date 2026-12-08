import type { Knex } from '@salesmora/data';
import { createFileStore, createStorageAdapter, withoutSuspendedWorkspaces, generateThumbnail, convertHeicToJpeg, isHeic, isProcessableImage, decryptFile, deserializeFileCiphertext, deserializeDekEnvelope } from '@salesmora/data';
import type { StorageAdapter } from '@salesmora/data';

export interface FileProcessingJob {
  fileId: string;
  workspaceId: string;
}

export interface FileProcessingResult {
  fileId: string;
  success: boolean;
  held: boolean;
  thumbnailCreated: boolean;
  heicConverted: boolean;
  error?: string;
}

/**
 * Process a file: decrypt, generate thumbnail, convert HEIC to JPEG.
 * Called by the worker when a file is in 'uploading' status.
 */
export async function processFileForStorage(
  db: Knex,
  storage: StorageAdapter,
  fileId: string,
): Promise<FileProcessingResult> {
  const store = await createFileStore(db, storage);
  const result: FileProcessingResult = {
    fileId,
    success: false,
    held: false,
    thumbnailCreated: false,
    heicConverted: false,
  };

  try {
    // Get file record
    const fileRow = await store.getFileForProcessing(fileId);
    if (!fileRow) {
      const heldFile = await db('files as f')
        .join('workspaces as w', 'w.id', 'f.workspaceId')
        .where('f.id', fileId)
        .whereNotNull('w.suspendedAt')
        .first('f.id');
      if (heldFile) {
        result.held = true;
        return result;
      }
      result.error = 'File not found';
      return result;
    }

    // Retrieve encrypted file from storage
    const encryptedData = await storage.get(fileRow.storageKey);

    // Decrypt the file
    console.log(`[FileWorker] Decrypting file ${fileId}...`);
    const encryptedEnvelope = deserializeFileCiphertext(encryptedData);
    const dekEnvelopeData = Buffer.from(fileRow.encryptedDekB64, 'base64');
    const dekEnvelopeMetadata = deserializeDekEnvelope(dekEnvelopeData);
    
    const decryptedResult = decryptFile({
      ...encryptedEnvelope,
      ...dekEnvelopeMetadata,
    });
    
    const decryptedFileBuffer = decryptedResult.plaintext;
    console.log(`[FileWorker] ✓ File ${fileId} decrypted successfully`);

    // Check if the file is an image for processing
    const isImage = await isProcessableImage(decryptedFileBuffer);

    if (isImage) {
      // Generate thumbnail
      const thumbnailBytes = await generateThumbnail(decryptedFileBuffer);
      if (thumbnailBytes) {
        result.thumbnailCreated = await db.transaction(async (trx: Knex.Transaction) =>
          store.storeThumbnail(trx, fileId, thumbnailBytes));
        if (result.thumbnailCreated) console.log(`[FileWorker] Thumbnail created for file ${fileId}`);
        else console.log(`[FileWorker] Thumbnail skipped for file ${fileId}: storage quota reached`);
      }

      // Check if HEIC and convert to JPEG
      if (await isHeic(decryptedFileBuffer)) {
        const jpegBytes = await convertHeicToJpeg(decryptedFileBuffer);
        if (jpegBytes) {
          await db.transaction(async (trx: Knex.Transaction) => {
            // Store the original HEIC
            await store.storeHeicOriginal(trx, fileId, decryptedFileBuffer);
            // TODO: Update the main file record to point to JPEG instead
            // For now, we keep the original, but in production we'd swap the main file to JPEG
            result.heicConverted = true;
          });
          console.log(`[FileWorker] HEIC converted to JPEG for file ${fileId}`);
        }
      }
    }

    // Mark file as ready
    await db.transaction(async (trx: Knex.Transaction) => {
      await store.markFileReady(trx, fileId);
    });

    result.success = true;
    console.log(`[FileWorker] File ${fileId} processing complete`);

    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message : 'Unknown error';
    console.error(`[FileWorker] Error processing file ${fileId}: ${result.error}`);

    // Mark file as failed
    try {
      await db.transaction(async (trx: Knex.Transaction) => {
        await store.markFileFailed(trx, fileId, result.error!);
      });
    } catch (failErr) {
      console.error(`[FileWorker] Failed to mark file ${fileId} as failed: ${failErr}`);
    }

    return result;
  }
}

/**
 * Clean up orphaned files:
 * - Files in 'uploading' state for >24 hours (incomplete uploads)
 */
export async function sweepOrphanedFiles(
  db: Knex,
  storage: StorageAdapter,
): Promise<{ cleaned: number; failed: number }> {
  const store = await createFileStore(db, storage);
  let cleaned = 0;
  let failed = 0;

  try {
    const now = new Date();
    const uploading24hAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    // Find orphaned files in uploading state
    // Uploads for a suspended workspace are held, not swept, until it is unsuspended.
    const orphans = await withoutSuspendedWorkspaces(db('files'), 'files.workspaceId')
      .where('status', 'uploading')
      .andWhere('createdAt', '<', uploading24hAgo)
      .limit(100);

    for (const orphan of orphans) {
      try {
        // Delete from storage if it exists
        try {
          await storage.delete(orphan.storageKey);
        } catch {
          // Ignore storage errors
        }

        // Mark as deleted in DB
        await db('files').where({ id: orphan.id }).update({
          deletedAt: new Date(),
          status: 'failed',
          failureReason: 'Orphaned file cleaned up by sweeper',
        });

        cleaned++;
        console.log(`[FileWorker] Cleaned orphaned file ${orphan.id}`);
      } catch (err) {
        failed++;
        console.error(`[FileWorker] Failed to clean orphaned file ${orphan.id}: ${err}`);
      }
    }

    console.log(`[FileWorker] Orphan sweep complete: ${cleaned} cleaned, ${failed} failed`);
    return { cleaned, failed };
  } catch (err) {
    console.error(`[FileWorker] Orphan sweep failed: ${err}`);
    return { cleaned: 0, failed: 1 };
  }
}
