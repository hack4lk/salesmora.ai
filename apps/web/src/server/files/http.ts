import 'server-only';
import { NextResponse } from 'next/server';
import {
  AuthorizationAccessError, FileNotFoundError, FileStorageError, QuotaExceededError,
  createFileStore, createStorageAdapter, decryptFile, deserializeFileCiphertext,
  logWorkOrderFileActivity, withFileAuthorization, type FileParent, type FileRecord, type Knex,
} from '@salesmora/data';
import { getSession } from '../auth/session';
import { enabledPermissions } from '../authorization/permissions';
import { isWorkspaceSuspended, workspaceSuspendedResponse } from '../http/suspension';
import { database } from '../workspaces/store';
import type { WorkOrderPhoto } from '../../features/work-orders/work-order-preview.types';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff' };
type FileListRow = FileRecord & { uploaderName: string | null; thumbnailStorageKey: string | null };
type Identity = { userId: string; workspaceId: string };

function failure(error: unknown, operation: string) {
  if (isWorkspaceSuspended(error)) return workspaceSuspendedResponse();
  if (error instanceof AuthorizationAccessError) return NextResponse.json({ error: 'You do not have permission to access these files.' }, { status: 403, headers });
  if (error instanceof FileNotFoundError) return NextResponse.json({ error: 'File not found' }, { status: 404, headers });
  if (error instanceof Error && error.name === 'ZodError') return NextResponse.json({ error: 'Invalid workspace, record, or file ID.' }, { status: 400, headers });
  if (error instanceof FileStorageError) {
    const status = error instanceof QuotaExceededError ? 413 : error.message.includes('type') ? 415 : 400;
    return NextResponse.json({ error: error.message }, { status, headers });
  }
  console.error(`[FileAPI] ${operation} failed:`, error);
  return NextResponse.json({ error: 'Could not process file request. Please try again.' }, { status: 500, headers });
}

async function activity(trx: Knex.Transaction, identity: Identity, parent: FileParent,
  action: 'file_uploaded' | 'file_removed', name: string, fileId: string, category?: string, actorName?: string) {
  try {
    await trx.transaction(async nested => {
      if (parent.kind === 'work_order') {
        await logWorkOrderFileActivity(nested, identity, parent.id, action, name);
      } else if (action === 'file_uploaded') {
        await nested('jobActivity').insert({
          id: crypto.randomUUID(), jobId: parent.id, workspaceId: identity.workspaceId, actorId: identity.userId,
          actorName: actorName || 'User', source: 'ui', type: 'file_upload',
          changes: JSON.stringify({ fileName: name, fileId, category }), createdAt: new Date(),
        });
      }
    });
  } catch (error) {
    console.error('[FileAPI] Could not record file activity:', error);
  }
}

export async function listFiles(request: Request, parent: FileParent) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sign in to access files.' }, { status: 401, headers });
  const workspaceId = new URL(request.url).searchParams.get('workspace');
  if (!workspaceId) return NextResponse.json({ error: 'Missing workspace parameter' }, { status: 400, headers });
  const identity = { userId: session.user.id, workspaceId };
  try {
    const result = await withFileAuthorization(database(), identity, enabledPermissions, { action: 'list', parent }, async (trx, _context, access) => {
      const rows: FileListRow[] = await trx('files as f').leftJoin('users as u', 'u.id', 'f.uploadedByUserId')
        .where({ 'f.workspaceId': workspaceId, 'f.entityType': parent.kind, 'f.entityId': parent.id, 'f.deletedAt': null })
        .orderBy('f.createdAt', 'desc').select('f.*', 'u.name as uploaderName');
      const path = parent.kind === 'job' ? 'jobs' : 'work-orders';
      const files = rows.map(row => {
        const isImage = row.mimeType.startsWith('image/');
        return {
          id: row.id, name: row.name, kind: isImage ? 'image' : 'document',
          category: row.categoryTag ?? 'other', caption: row.caption ?? '', uploader: row.uploaderName ?? 'User',
          uploadedAt: new Date(row.createdAt).toISOString(), state: row.status,
          thumbnailUrl: row.status === 'ready' && isImage && row.thumbnailStorageKey
            ? `/api/${path}/${parent.id}/files/${row.id}/thumbnail?workspace=${workspaceId}` : null,
          canRemove: access.canRemove(row.uploadedByUserId),
        } as WorkOrderPhoto;
      });
      return { files, canUpload: access.canUpload };
    });
    return NextResponse.json(result, { headers });
  } catch (error) { return failure(error, 'list'); }
}

export async function uploadFile(request: Request, parent: FileParent) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sign in to upload files.' }, { status: 401, headers });
  try {
    const form = await request.formData();
    const file = form.get('file'), workspaceId = form.get('workspaceId'), category = form.get('category'), caption = form.get('caption');
    if (!(file instanceof File) || typeof workspaceId !== 'string' || !workspaceId || typeof category !== 'string'
        || !['before', 'after', 'other'].includes(category) || (caption !== null && typeof caption !== 'string')) {
      return NextResponse.json({ error: 'Invalid file, workspace, category, or caption.' }, { status: 400, headers });
    }
    const identity = { userId: session.user.id, workspaceId };
    const fileRecord = await withFileAuthorization(database(), identity, enabledPermissions, { action: 'upload', parent }, async trx => {
      const store = await createFileStore(trx, createStorageAdapter());
      const record = await store.uploadFile({ ...identity, permissions: {} }, {
        entityType: parent.kind, entityId: parent.id, name: file.name, mimeType: file.type,
        data: Buffer.from(await file.arrayBuffer()), categoryTag: category, caption: caption ?? '',
      });
      await activity(trx, identity, parent, 'file_uploaded', file.name, record.id, category, session.user.name);
      return record;
    });
    return NextResponse.json({ success: true, fileId: fileRecord.id, name: fileRecord.name,
      message: 'File uploaded successfully. Processing will begin shortly.' }, { status: 201, headers });
  } catch (error) { return failure(error, 'upload'); }
}

export async function downloadFile(request: Request, parent: FileParent, fileId: string) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sign in to download files.' }, { status: 401, headers });
  const workspaceId = new URL(request.url).searchParams.get('workspace');
  if (!workspaceId) return NextResponse.json({ error: 'Missing workspace parameter' }, { status: 400, headers });
  const identity = { userId: session.user.id, workspaceId };
  try {
    return await withFileAuthorization(database(), identity, enabledPermissions, { action: 'read', parent, fileId }, async (trx, _context, access) => {
      if (!access.file) throw new FileNotFoundError('File not found');
      const store = await createFileStore(trx, createStorageAdapter());
      const buffer = await store.downloadFile({ ...identity, permissions: {} }, access.file.id);
      return new NextResponse(Buffer.from(buffer), { headers: { ...headers,
        'Content-Type': access.file.mimeType || 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${encodeURIComponent(access.file.name)}"`,
        'Content-Length': buffer.length.toString() } });
    });
  } catch (error) { return failure(error, 'download'); }
}

export async function removeFile(request: Request, parent: FileParent, fileId: string) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sign in to remove files.' }, { status: 401, headers });
  const workspaceId = new URL(request.url).searchParams.get('workspace');
  if (!workspaceId) return NextResponse.json({ error: 'Missing workspace parameter' }, { status: 400, headers });
  const identity = { userId: session.user.id, workspaceId };
  try {
    await withFileAuthorization(database(), identity, enabledPermissions, { action: 'remove', parent, fileId }, async (trx, _context, access) => {
      if (!access.file) throw new FileNotFoundError('File not found');
      const store = await createFileStore(trx, createStorageAdapter());
      await store.removeFile({ ...identity, permissions: {} }, access.file.id);
      if (parent.kind === 'work_order') await activity(trx, identity, parent, 'file_removed', access.file.name, access.file.id);
    });
    return NextResponse.json({ success: true, message: 'File removed successfully.' }, { headers });
  } catch (error) { return failure(error, 'remove'); }
}

export async function thumbnailFile(request: Request, parent: FileParent, fileId: string) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'Sign in to access files.' }, { status: 401, headers });
  const workspaceId = new URL(request.url).searchParams.get('workspace');
  if (!workspaceId) return NextResponse.json({ error: 'Missing workspace parameter' }, { status: 400, headers });
  const identity = { userId: session.user.id, workspaceId };
  try {
    return await withFileAuthorization(database(), identity, enabledPermissions, { action: 'read', parent, fileId }, async (_trx, _context, access) => {
      if (!access.file?.thumbnailStorageKey || !access.file.thumbnailEncryptedDekB64)
        return NextResponse.json({ error: 'No thumbnail available for this file' }, { status: 404, headers });
      const encrypted = await createStorageAdapter().get(access.file.thumbnailStorageKey);
      const ciphertext = deserializeFileCiphertext(Buffer.from(encrypted));
      const dek = Buffer.from(access.file.thumbnailEncryptedDekB64, 'base64');
      const { plaintext } = decryptFile({
        dekIv: dek.subarray(0, 16), dekAuthTag: dek.subarray(16, 32), encryptedDek: dek.subarray(32),
        fileIv: ciphertext.fileIv, fileAuthTag: ciphertext.fileAuthTag, ciphertext: ciphertext.ciphertext,
      });
      return new NextResponse(new Uint8Array(plaintext), { headers: { ...headers,
        'Content-Type': 'image/webp', 'Content-Length': plaintext.length.toString() } });
    });
  } catch (error) { return failure(error, 'thumbnail'); }
}
