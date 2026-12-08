import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { permissionIds, type PermissionId } from '@salesmora/contracts';
import { AuthorizationAccessError, initializeWorkspacePolicy, loadWorkspaceAuthorization, withWorkspaceAuthoritySnapshot } from '../authorization/store';
import { migrateFreshBaseline } from '../baseline-runner';
import { createDatabase } from '../database';
import { withFileAuthorization, type FileAccessRequest, type FileParent } from './access';
import { FileNotFoundError, FileStorageError, FileStore, readStorageUsage } from './store';
import { StorageAdapter, type StorageObject } from './storage-adapter';

const env = fileURLToPath(new URL('../../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL || !['localhost', '127.0.0.1'].includes(new URL(connection).hostname) || !new URL(connection).pathname.endsWith('_test')) {
  throw Error('Separate local test database required.');
}
const admin = createDatabase(connection), name = `file_access_${randomUUID().replaceAll('-', '')}_test`;
const url = new URL(connection); url.pathname = '/' + name;
const db = createDatabase(url.toString()), webUrl = new URL(url);
webUrl.searchParams.set('options', '-c role=salesmora_web');
const web = createDatabase(webUrl.toString());
process.env.FILE_MASTER_KEY = randomBytes(32).toString('base64');
class MemoryStorage extends StorageAdapter {
  objects = new Map<string, StorageObject>();
  constructor() {
    super({ endpoint: 'http://127.0.0.1', bucket: 'fixture', region: 'fixture', accessKeyId: 'fixture', secretAccessKey: 'fixture' });
  }
  override async put(key: string, object: StorageObject) { this.objects.set(key, object); }
  override async get(key: string) {
    const object = this.objects.get(key);
    if (!object) throw Error('Fixture object not found');
    return Buffer.from(object.data);
  }
  override async delete(key: string) { this.objects.delete(key); }
}
const storage = new MemoryStorage();
const workspaceId = randomUUID(), otherWorkspaceId = randomUUID(), customerId = randomUUID();
const users = Object.fromEntries(['owner', 'office', 'field', 'colleague', 'stranger', 'outsider'].map(role => [role, randomUUID()]));
const jobId = randomUUID(), otherJobId = randomUUID(), workOrderId = randomUUID(), draftId = randomUUID(), doneId = randomUUID();
const jobFile = randomUUID(), fieldFile = randomUUID(), workOrderFile = randomUUID(), processingFile = randomUUID(), otherJobFile = randomUUID(), doneFile = randomUUID();
const job: FileParent = { kind: 'job', id: jobId }, order: FileParent = { kind: 'work_order', id: workOrderId };
const identity = (role: string, workspace = workspaceId) => ({ userId: users[role], workspaceId: workspace });
const check = (role: string, request: FileAccessRequest, enabled: readonly PermissionId[] = permissionIds, workspace = workspaceId) =>
  withFileAuthorization(web, identity(role, workspace), enabled, request, async (_trx, _context, access) => access);
const list = (parent: FileParent): FileAccessRequest => ({ action: 'list', parent });
const upload = (parent: FileParent): FileAccessRequest => ({ action: 'upload', parent });
const read = (parent: FileParent, fileId: string): FileAccessRequest => ({ action: 'read', parent, fileId });
const remove = (parent: FileParent, fileId: string): FileAccessRequest => ({ action: 'remove', parent, fileId });
let created = false;

try {
  await admin.raw('CREATE DATABASE ??', [name]);
  created = true;
  await migrateFreshBaseline(db);
  await db.transaction(async trx => {
    const now = new Date();
    await trx('users').insert(Object.entries(users).map(([role, id]) => ({
      id, name: role, email: `${id}@example.test`, createdAt: now, updatedAt: now, termsVersion: 'fixture', termsAcceptedAt: now,
    })));
    for (const [id, owner] of [[workspaceId, users.owner], [otherWorkspaceId, users.outsider]]) {
      await trx('workspaces').insert({ id, ownerId: owner, businessName: 'Fixture', businessType: 'plumbing', postalCode: '', serviceRange: '', timezone: 'America/New_York' });
      await trx('workspaceMemberships').insert({ workspaceId: id, userId: owner, role: 'owner' });
      await initializeWorkspacePolicy(trx, { workspaceId: id, userId: owner });
    }
    await trx('workspaceMemberships').insert(['office', 'field', 'colleague', 'stranger'].map(role => ({
      workspaceId, userId: users[role], role: role === 'office' ? 'office' : 'field',
    })));
    await trx('customers').insert({ id: customerId, workspaceId, name: 'Fixture', type: 'person', companyName: '', email: '', phone: '', location: '', internalNotes: '' });
    for (const [id, primaryOwnerId] of [[jobId, users.field], [otherJobId, users.office]]) {
      await trx('jobs').insert({ id, workspaceId, customerId, customerName: 'Fixture', title: 'Fixture', service: '', location: '', description: '', primaryOwnerId });
    }
    await trx('jobTeamMembers').insert({ workspaceId, jobId, userId: users.colleague });
    const base = { workspaceId, jobId, instructions: '', accessNotes: '', safetyNotes: '', title: 'Fixture' };
    await trx('workOrders').insert([
      { ...base, id: workOrderId, status: 'issued', issuedAt: now, primaryAssigneeId: users.field },
      { ...base, id: draftId, status: 'draft', primaryAssigneeId: users.office },
      { ...base, id: doneId, status: 'completed', issuedAt: now, completedAt: now },
    ]);
    const file = (id: string, entityType: string, entityId: string, uploadedByUserId: string, status = 'ready') => ({
      id, workspaceId, entityType, entityId, uploadedByUserId, status, name: 'fixture.txt', mimeType: 'text/plain',
      sizeBytes: 1, storageKey: id, encryptedDekB64: 'fixture',
    });
    await trx('files').insert([
      file(jobFile, 'job', jobId, users.owner),
      file(fieldFile, 'job', jobId, users.field),
      file(workOrderFile, 'work_order', workOrderId, users.field),
      file(processingFile, 'job', jobId, users.field, 'uploading'),
      file(otherJobFile, 'job', otherJobId, users.office),
      file(doneFile, 'work_order', doneId, users.office),
    ]);
  });

  for (const parent of [job, order]) {
    for (const role of ['owner', 'office', 'field', 'colleague']) {
      assert.equal((await check(role, list(parent))).canUpload, true);
      await check(role, upload(parent));
    }
    await assert.rejects(check('stranger', list(parent)), AuthorizationAccessError);
    await assert.rejects(check('outsider', list(parent), permissionIds, otherWorkspaceId), AuthorizationAccessError);
    const readPermission = parent.kind === 'job' ? 'jobs.read' : 'workorders.read';
    const writePermission = parent.kind === 'job' ? 'jobs.progress.create' : 'workorders.progress';
    await assert.rejects(check('field', list(parent), permissionIds.filter(id => id !== readPermission)), AuthorizationAccessError);
    await assert.rejects(check('field', upload(parent), permissionIds.filter(id => id !== writePermission)), AuthorizationAccessError);
    assert.equal((await check('field', list(parent), permissionIds.filter(id => id !== writePermission))).canUpload, false);
  }
  await check('field', read(job, fieldFile));
  await assert.rejects(check('field', read(job, workOrderFile)), FileNotFoundError);
  await assert.rejects(check('office', read(job, otherJobFile)), FileNotFoundError);
  await assert.rejects(check('field', read(order, jobFile)), FileNotFoundError);
  await assert.rejects(check('field', read(job, processingFile)), FileStorageError);
  await check('field', remove(job, fieldFile));
  await check('office', remove(job, fieldFile));
  await check('owner', remove(order, workOrderFile));
  await assert.rejects(check('colleague', remove(job, fieldFile)), AuthorizationAccessError);
  await assert.rejects(check('field', remove(job, jobFile)), AuthorizationAccessError);
  assert.equal((await check('colleague', list(job))).canRemove(users.field), false);
  assert.equal((await check('office', list(job))).canRemove(users.field), true);
  await db('jobTeamMembers').where({ workspaceId, jobId, userId: users.colleague }).delete();
  await assert.rejects(check('colleague', list(job)), AuthorizationAccessError);
  await assert.rejects(check('colleague', list(order)), AuthorizationAccessError);
  await db('jobTeamMembers').insert({ workspaceId, jobId, userId: users.colleague });
  const uploaded = await withFileAuthorization(web, identity('field'), permissionIds, upload(job), async trx =>
    new FileStore(trx, storage).uploadFile({ ...identity('field'), permissions: {} }, {
      entityType: 'job', entityId: jobId, name: 'upload.txt', mimeType: 'text/plain', data: Buffer.from('protected'),
    }));
  await db('files').where({ id: uploaded.id }).update({ status: 'ready' });
  const plaintext = await withFileAuthorization(web, identity('field'), permissionIds, read(job, uploaded.id), async trx =>
    new FileStore(trx, storage).downloadFile({ ...identity('field'), permissions: {} }, uploaded.id));
  assert.equal(plaintext.toString(), 'protected');
  const usedBeforeRemoval = (await readStorageUsage(db, workspaceId)).usedBytes;
  await withFileAuthorization(web, identity('field'), permissionIds, remove(job, uploaded.id), async trx =>
    new FileStore(trx, storage).removeFile({ ...identity('field'), permissions: {} }, uploaded.id));
  assert.equal((await readStorageUsage(db, workspaceId)).usedBytes, usedBeforeRemoval - 9);
  assert.equal(storage.objects.size, 0);

  const draft: FileParent = { kind: 'work_order', id: draftId }, done: FileParent = { kind: 'work_order', id: doneId };
  await check('office', upload(draft));
  await assert.rejects(check('field', list(draft)), AuthorizationAccessError);
  assert.equal((await check('office', list(done))).canUpload, false);
  await assert.rejects(check('office', upload(done)), AuthorizationAccessError);
  await assert.rejects(check('office', remove(done, doneFile)), AuthorizationAccessError);
  await db('workOrders').where({ id: doneId }).update({ archivedAt: new Date() });
  assert.equal((await check('office', list(done))).canUpload, false);
  await db('workOrders').where({ id: workOrderId }).update({ archivedAt: new Date() });
  await assert.rejects(check('office', upload(order)), AuthorizationAccessError);
  await db('workOrders').where({ id: workOrderId }).update({ archivedAt: null });
  for (const [parent, table, id] of [[job, 'jobs', jobId], [order, 'workOrders', workOrderId]] as const) {
    await withFileAuthorization(web, identity('office'), permissionIds, list(parent), async () => {
      await assert.rejects(db.transaction(async trx => {
        await trx.raw("SET LOCAL lock_timeout = '100ms'");
        await trx(table).where({ id }).update({ title: 'Changed concurrently' });
      }), (error: { code?: string }) => error.code === '55P03');
    });
  }
  const staleField = await loadWorkspaceAuthorization(web, identity('field'), permissionIds);
  const grant = await db('workspaceRolePolicies').where({ workspaceId, role: 'field', permission: 'jobs.progress.create' }).first();
  assert.ok(grant);
  await db('workspaceRolePolicies').where({ workspaceId, role: 'field', permission: 'jobs.progress.create' }).delete();
  await withWorkspaceAuthoritySnapshot(web, staleField, async () => {
    assert.equal((await check('field', list(job))).canUpload, false);
    await assert.rejects(check('field', upload(job)), AuthorizationAccessError);
  });
  await db('workspaceRolePolicies').insert(grant);
  await db('workspaceMemberships').where({ workspaceId, userId: users.field }).delete();
  await withWorkspaceAuthoritySnapshot(web, staleField, async () => {
    await assert.rejects(check('field', list(job)), AuthorizationAccessError);
    await assert.rejects(check('field', upload(job)), AuthorizationAccessError);
  });
  await db('jobs').where({ id: jobId }).update({ status: 'completed' });
  assert.equal((await check('office', list(job))).canUpload, false);
  await assert.rejects(check('office', remove(job, fieldFile)), AuthorizationAccessError);
  await db('workspaces').where({ id: workspaceId }).update({ suspendedAt: new Date(), suspendedReason: 'Fixture' });
  await assert.rejects(check('office', list(job)), AuthorizationAccessError);
  console.log('File access: workspace, parent scope, permissions, file binding, removal, status and revocation passed.');
} finally {
  storage.close();
  await web.destroy();
  await db.destroy();
  if (created) await admin.raw('DROP DATABASE ?? WITH (FORCE)', [name]);
  await admin.destroy();
}
