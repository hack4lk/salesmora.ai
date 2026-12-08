import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { permissionIds, type WorkspacePlanId } from '@salesmora/contracts';
import { AuthorizationAccessError, initializeWorkspacePolicy } from '../authorization/store';
import { migrateFreshBaseline } from '../baseline-runner';
import { createDatabase } from '../database';
import { readWorkspaceBilling } from '../billing/summary';
import { StorageAdapter, type StorageObject } from './storage-adapter';
import { FileStore, QuotaExceededError } from './store';

const env = fileURLToPath(new URL('../../../../.env.local', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL || !['localhost', '127.0.0.1'].includes(new URL(connection).hostname) || !new URL(connection).pathname.endsWith('_test')) {
  throw Error('Separate local test database required.');
}
process.env.FILE_MASTER_KEY = randomBytes(32).toString('base64');
process.env.BILLING_SANDBOX_ENABLED = 'true';
const admin = createDatabase(connection);
const name = `file_capacity_${randomUUID().replaceAll('-', '')}_test`;
const url = new URL(connection);
url.pathname = '/' + name;
const db = createDatabase(url.toString());
const webUrl = new URL(url);
webUrl.searchParams.set('options', '-c role=salesmora_web');
const web = createDatabase(webUrl.toString());
const workerUrl = new URL(url);
workerUrl.searchParams.set('options', '-c role=salesmora_worker');
const worker = createDatabase(workerUrl.toString());

class MemoryStorage extends StorageAdapter {
  objects = new Map<string, StorageObject>();
  constructor() {
    super({ endpoint: 'http://127.0.0.1', bucket: 'fixture', region: 'fixture', accessKeyId: 'fixture', secretAccessKey: 'fixture' });
  }
  override async put(key: string, object: StorageObject) { this.objects.set(key, object); }
  override async delete(key: string) { this.objects.delete(key); }
}
const storage = new MemoryStorage();
const store = new FileStore(web, storage);
let created = false;

async function fixture(plan: WorkspacePlanId) {
  const workspaceId = randomUUID(), userId = randomUUID(), now = new Date();
  await db('users').insert({ id: userId, name: 'Fixture', email: `${userId}@example.test`, emailVerified: true, createdAt: now, updatedAt: now, termsVersion: 'fixture', termsAcceptedAt: now });
  await db.transaction(async trx => {
    await trx('workspaces').insert({ id: workspaceId, ownerId: userId, businessName: 'Fixture', businessType: 'roofing', postalCode: '', serviceRange: '', timezone: 'America/New_York' });
    await trx('workspaceMemberships').insert({ workspaceId, userId, role: 'owner' });
    await initializeWorkspacePolicy(trx, { workspaceId, userId });
    await trx('workspaceSubscriptions').insert({ workspaceId, plan, status: plan === 'free' ? 'free' : 'active', catalogVersion: 'fixture', paidThrough: plan === 'free' ? null : new Date(Date.now() + 86400000) });
  });
  return { workspaceId, userId, permissions: {} };
}
async function seed(context: Awaited<ReturnType<typeof fixture>>, sizeBytes: number, thumbnailSizeBytes = 0) {
  const id = randomUUID();
  await db('files').insert({
    id, workspaceId: context.workspaceId, entityType: 'test', entityId: randomUUID(), uploadedByUserId: context.userId,
    name: 'fixture.txt', mimeType: 'text/plain', sizeBytes, status: 'ready',
    storageKey: id, encryptedDekB64: 'fixture',
    thumbnailSizeBytes, thumbnailStorageKey: thumbnailSizeBytes ? `${id}-thumbnail` : null,
  });
  return id;
}
function upload(context: Awaited<ReturnType<typeof fixture>>, bytes: number) {
  return store.uploadFile(context, { entityType: 'test', entityId: randomUUID(), name: 'upload.txt', mimeType: 'text/plain', data: Buffer.alloc(bytes) });
}

try {
  await admin.raw('CREATE DATABASE ??', [name]);
  created = true;
  await migrateFreshBaseline(db);
  for (const [plan, quota] of [['free', 1_000_000_000], ['standard', 10_000_000_000], ['premium', 25_000_000_000]] as const) {
    const context = await fixture(plan);
    assert.equal((await store.getStorageUsage(db, context.workspaceId)).quotaBytes, quota);
  }
  const context = await fixture('free');
  await seed(context, 999_999_990);
  const file = await upload(context, 5);
  assert.equal((await store.getStorageUsage(db, context.workspaceId)).usedBytes, 999_999_995);
  const billing = await readWorkspaceBilling(web, context.userId, context.workspaceId, permissionIds);
  assert.deepEqual(billing.snapshot.usage.storage, { usedBytes: 999_999_995, limitBytes: 1_000_000_000 });
  await assert.rejects(readWorkspaceBilling(web, randomUUID(), context.workspaceId, permissionIds), AuthorizationAccessError);
  assert.equal(await worker.transaction(trx => store.storeThumbnail(trx, file.id, Buffer.alloc(6))), false);
  assert.equal(await worker.transaction(trx => store.storeThumbnail(trx, file.id, Buffer.alloc(5))), true);
  assert.equal(storage.objects.has(`${context.workspaceId}/${file.id}-thumbnail`), true);
  assert.equal((await store.getStorageUsage(db, context.workspaceId)).usedBytes, 1_000_000_000);
  await assert.rejects(upload(context, 1), { name: 'Error', message: 'Workspace storage quota exceeded. Remove files or ask the owner to upgrade.' });
  await store.removeFile(context, file.id);
  assert.equal(storage.objects.has(`${context.workspaceId}/${file.id}-thumbnail`), false);
  assert.equal((await store.getStorageUsage(db, context.workspaceId)).usedBytes, 999_999_990);
  const simultaneous = await Promise.allSettled([upload(context, 6), upload(context, 6)]);
  assert.equal(simultaneous.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(simultaneous.filter(result => result.status === 'rejected' && result.reason instanceof QuotaExceededError).length, 1);
  assert.equal((await store.getStorageUsage(db, context.workspaceId)).usedBytes, 999_999_996);

  const upgraded = await fixture('standard');
  await seed(upgraded, 1_000_000_001);
  await upload(upgraded, 1);
  await db('workspaceSubscriptions').where({ workspaceId: upgraded.workspaceId }).update({ plan: 'free', status: 'free', paidThrough: null });
  assert.equal((await store.getStorageUsage(db, upgraded.workspaceId)).usedBytes, 1_000_000_002);
  await assert.rejects(upload(upgraded, 1), QuotaExceededError);
  await db('workspaces').where({ id: upgraded.workspaceId }).update({ planOverride: 'premium', planOverrideReason: 'Fixture', planOverrideId: randomUUID(), planOverrideEndsAt: new Date(Date.now() + 86400000) });
  await upload(upgraded, 1);
  assert.deepEqual((await readWorkspaceBilling(web, upgraded.userId, upgraded.workspaceId, permissionIds)).snapshot.usage.storage,
    { usedBytes: 1_000_000_003, limitBytes: 25_000_000_000 });
  await db('workspaces').where({ id: upgraded.workspaceId }).update({ planOverrideEndsAt: new Date(0) });
  await assert.rejects(upload(upgraded, 1), QuotaExceededError);
  console.log('Storage capacity: plan limits, reconciliation, thumbnails, concurrent uploads, downgrade and override passed.');
} finally {
  storage.close();
  await web.destroy();
  await worker.destroy();
  await db.destroy();
  if (created) await admin.raw('DROP DATABASE ?? WITH (FORCE)', [name]);
  await admin.destroy();
}
