import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(), getSession: vi.fn(), select: vi.fn(), insert: vi.fn(),
  createStore: vi.fn(), upload: vi.fn(), download: vi.fn(), remove: vi.fn(),
  storageGet: vi.fn(), storage: vi.fn(), activity: vi.fn(), decrypt: vi.fn(),
  access: { file: null as null | Record<string, unknown>, canUpload: true, canRemove: vi.fn() },
}));
vi.mock('server-only', () => ({}));
vi.mock('@salesmora/data', () => {
  class AuthorizationAccessError extends Error {}
  class FileStorageError extends Error {}
  return {
    AuthorizationAccessError, FileStorageError,
    FileNotFoundError: class extends FileStorageError {},
    QuotaExceededError: class extends FileStorageError {},
    withFileAuthorization: mocks.authorize, createFileStore: mocks.createStore,
    createStorageAdapter: mocks.storage, logWorkOrderFileActivity: mocks.activity,
    deserializeFileCiphertext: () => ({ fileIv: Buffer.alloc(16), fileAuthTag: Buffer.alloc(16), ciphertext: Buffer.alloc(0) }),
    decryptFile: mocks.decrypt,
  };
});
vi.mock('../../server/auth/session', () => ({ getSession: mocks.getSession }));
vi.mock('../../server/authorization/permissions', () => ({ enabledPermissions: ['jobs.read', 'workorders.read'] }));
vi.mock('../../server/http/suspension', () => ({ isWorkspaceSuspended: () => false, workspaceSuspendedResponse: vi.fn() }));
vi.mock('../../server/workspaces/store', () => ({ database: () => 'database' }));

import { AuthorizationAccessError, FileNotFoundError, QuotaExceededError } from '@salesmora/data';
import { GET as jobFiles, POST as jobUpload } from './jobs/[jobId]/files/route';
import { GET as jobDownload, DELETE as jobRemove } from './jobs/[jobId]/files/[fileId]/route';
import { GET as jobThumbnail } from './jobs/[jobId]/files/[fileId]/thumbnail/route';
import { GET as workOrderFiles, POST as workOrderUpload } from './work-orders/[workOrderId]/files/route';
import { GET as workOrderDownload, DELETE as workOrderRemove } from './work-orders/[workOrderId]/files/[fileId]/route';
import { GET as workOrderThumbnail } from './work-orders/[workOrderId]/files/[fileId]/thumbnail/route';

const trx = Object.assign(() => {
  const query = { leftJoin: () => query, where: () => query, orderBy: () => query, select: mocks.select, insert: mocks.insert };
  return query;
}, { transaction: (run: (transaction: unknown) => Promise<void>) => run(trx) });
const get = () => new Request('http://localhost/files?workspace=workspace');
const post = () => {
  const form = new FormData();
  form.set('workspaceId', 'workspace');
  form.set('category', 'before');
  form.set('file', new File(['image'], 'image.jpg', { type: 'image/jpeg' }));
  return new Request('http://localhost/files', { method: 'POST', body: form });
};
const routes = [
  {
    name: 'job', parent: { kind: 'job', id: 'job' }, path: 'jobs/job',
    list: () => jobFiles(get(), { params: Promise.resolve({ jobId: 'job' }) }),
    upload: () => jobUpload(post(), { params: Promise.resolve({ jobId: 'job' }) }),
    download: () => jobDownload(get(), { params: Promise.resolve({ jobId: 'job', fileId: 'file' }) }),
    remove: () => jobRemove(get(), { params: Promise.resolve({ jobId: 'job', fileId: 'file' }) }),
    thumbnail: () => jobThumbnail(get(), { params: Promise.resolve({ jobId: 'job', fileId: 'file' }) }),
  },
  {
    name: 'work order', parent: { kind: 'work_order', id: 'order' }, path: 'work-orders/order',
    list: () => workOrderFiles(get(), { params: Promise.resolve({ workOrderId: 'order' }) }),
    upload: () => workOrderUpload(post(), { params: Promise.resolve({ workOrderId: 'order' }) }),
    download: () => workOrderDownload(get(), { params: Promise.resolve({ workOrderId: 'order', fileId: 'file' }) }),
    remove: () => workOrderRemove(get(), { params: Promise.resolve({ workOrderId: 'order', fileId: 'file' }) }),
    thumbnail: () => workOrderThumbnail(get(), { params: Promise.resolve({ workOrderId: 'order', fileId: 'file' }) }),
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: 'user', name: 'User' } });
  mocks.access.file = { id: 'file', name: 'image.jpg', mimeType: 'image/jpeg',
    thumbnailStorageKey: 'key', thumbnailEncryptedDekB64: Buffer.alloc(32).toString('base64') };
  mocks.access.canRemove.mockImplementation((uploader: string) => uploader === 'user');
  mocks.authorize.mockImplementation(async (_db, _identity, _enabled, _request, run) => run(trx, {}, mocks.access));
  mocks.createStore.mockResolvedValue({ uploadFile: mocks.upload, downloadFile: mocks.download, removeFile: mocks.remove });
  mocks.upload.mockResolvedValue({ id: 'file', name: 'image.jpg' });
  mocks.download.mockResolvedValue(Buffer.from('file'));
  mocks.remove.mockResolvedValue(undefined);
  mocks.storage.mockReturnValue({ get: mocks.storageGet });
  mocks.storageGet.mockResolvedValue(Buffer.from('encrypted'));
  mocks.decrypt.mockReturnValue({ plaintext: Buffer.from('thumbnail') });
  const file = { mimeType: 'image/jpeg', status: 'ready', name: 'image.jpg', categoryTag: 'before', createdAt: new Date(), uploaderName: 'Owner' };
  mocks.select.mockResolvedValue([
    { ...file, id: 'without-thumbnail', uploadedByUserId: 'another', thumbnailStorageKey: null },
    { ...file, id: 'with-thumbnail', uploadedByUserId: 'user', thumbnailStorageKey: 'key' },
  ]);
});

describe.each(routes)('$name file routes', route => {
  it('lists only existing thumbnails and applies removal capability', async () => {
    const response = await route.list();
    expect(response.status).toBe(200);
    const { files, canUpload } = await response.json();
    expect(canUpload).toBe(true);
    expect(files.map((file: { thumbnailUrl: string | null }) => file.thumbnailUrl)).toEqual([
      null, `/api/${route.path}/files/with-thumbnail/thumbnail?workspace=workspace`,
    ]);
    expect(files.map((file: { canRemove: boolean }) => file.canRemove)).toEqual([false, true]);
    expect(mocks.authorize).toHaveBeenCalledWith('database', { userId: 'user', workspaceId: 'workspace' },
      expect.anything(), { action: 'list', parent: route.parent }, expect.any(Function));
  });

  it.each(['list', 'upload', 'download', 'remove', 'thumbnail'] as const)('denies %s before file I/O', async action => {
    mocks.authorize.mockRejectedValue(new AuthorizationAccessError());
    const response = await route[action]();
    expect(response.status).toBe(403);
    expect(mocks.createStore).not.toHaveBeenCalled();
    expect(mocks.storageGet).not.toHaveBeenCalled();
  });

  it('runs uploads and standard removal with the authorized transaction', async () => {
    expect((await route.upload()).status).toBe(201);
    expect(mocks.createStore).toHaveBeenCalledWith(trx, expect.anything());
    expect(mocks.upload).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'workspace', userId: 'user' }),
      expect.objectContaining({ entityType: route.parent.kind, entityId: route.parent.id }));
    expect((await route.remove()).status).toBe(200);
    expect(mocks.authorize).toHaveBeenLastCalledWith('database', expect.anything(), expect.anything(),
      { action: 'remove', parent: route.parent, fileId: 'file' }, expect.any(Function));
    expect(mocks.remove).toHaveBeenCalledWith(expect.anything(), 'file');
  });

  it('binds downloads and thumbnails to their parent and prevents caching', async () => {
    for (const action of ['download', 'thumbnail'] as const) {
      const response = await route[action]();
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(mocks.authorize).toHaveBeenLastCalledWith('database', expect.anything(), expect.anything(),
        { action: 'read', parent: route.parent, fileId: 'file' }, expect.any(Function));
    }
  });

  it('returns 404 without storage access when a file belongs to another parent', async () => {
    mocks.authorize.mockRejectedValue(new FileNotFoundError());
    for (const action of ['download', 'remove', 'thumbnail'] as const) {
      expect((await route[action]()).status).toBe(404);
    }
    expect(mocks.createStore).not.toHaveBeenCalled();
    expect(mocks.storageGet).not.toHaveBeenCalled();
  });

  it('does not fetch an absent thumbnail', async () => {
    mocks.access.file = { ...mocks.access.file, thumbnailStorageKey: null };
    expect((await route.thumbnail()).status).toBe(404);
    expect(mocks.storageGet).not.toHaveBeenCalled();
  });

  it('preserves the storage quota error for uploads', async () => {
    mocks.upload.mockRejectedValue(new QuotaExceededError('Workspace storage quota exceeded.'));
    const response = await route.upload();
    expect(response.status).toBe(413);
    expect((await response.json()).error).toContain('quota exceeded');
  });
});
