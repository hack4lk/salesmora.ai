import type { Knex } from 'knex';
import { z } from 'zod';
import type { AuthorizationContext, JobStatus, PermissionId } from '@salesmora/contracts';
import { authorize, isClosedJob } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead, type WorkspaceIdentity } from '../authorization/store';
import { scopedJobQuery } from '../jobs/query';
import { resource as workOrderResource, scoped as scopedWorkOrders, selects as workOrderSelects, type Row as WorkOrderRow } from '../work-orders/store';
import { FileNotFoundError, FileStorageError } from './store';

export type FileParent = { kind: 'job' | 'work_order'; id: string };
export type FileAccessRequest =
  | { action: 'list' | 'upload'; parent: FileParent }
  | { action: 'read' | 'remove'; parent: FileParent; fileId: string };

type BoundFile = {
  id: string; uploadedByUserId: string; status: 'uploading' | 'ready' | 'failed';
  name: string; mimeType: string; thumbnailStorageKey: string | null; thumbnailEncryptedDekB64: string | null;
};
export type FileAccess = {
  canUpload: boolean;
  canRemove: (uploadedByUserId: string) => boolean;
  file: BoundFile | null;
};

async function parentCanChange(trx: Knex.Transaction, context: AuthorizationContext, parent: FileParent): Promise<boolean> {
  if (parent.kind === 'job') {
    const locked = await trx('jobs as j').where({ 'j.workspaceId': context.workspaceId, 'j.id': parent.id })
      .forShare('j').first('j.id');
    if (!locked) throw new AuthorizationAccessError();
    const row = await scopedJobQuery(trx, context).query.where('j.id', parent.id)
      .select('j.id', 'j.workspaceId', 'j.primaryOwnerId', 'j.status',
        trx.raw(`(SELECT coalesce(array_agg(t."userId"), ARRAY[]::text[])
          FROM "jobTeamMembers" t WHERE t."workspaceId"=j."workspaceId" AND t."jobId"=j.id) AS "teamUserIds"`))
      .first<{ id: string; workspaceId: string; primaryOwnerId: string | null; status: JobStatus; teamUserIds: string[] }>();
    if (!row) throw new AuthorizationAccessError();
    const resource = { kind: 'job' as const, id: row.id, workspaceId: row.workspaceId, ownerId: row.primaryOwnerId, teamUserIds: row.teamUserIds };
    if (!authorize(context, { permission: 'jobs.read', resource }).allowed) throw new AuthorizationAccessError();
    return !isClosedJob(row.status) && authorize(context, { permission: 'jobs.progress.create', resource }).allowed;
  }

  const locked = await trx('workOrders as w')
    .join('jobs as j', join => join.on('j.workspaceId', 'w.workspaceId').andOn('j.id', 'w.jobId'))
    .where({ 'w.workspaceId': context.workspaceId, 'w.id': parent.id })
    .forShare('w', 'j').first('w.id');
  if (!locked) throw new AuthorizationAccessError();
  const row: WorkOrderRow | undefined = await scopedWorkOrders(trx, context)
    .where('w.id', parent.id).select(...workOrderSelects(trx)).first();
  if (!row) throw new AuthorizationAccessError();
  const resource = workOrderResource(row);
  if (!authorize(context, { permission: 'workorders.read', resource }).allowed) throw new AuthorizationAccessError();
  return !row.archivedAt && !['completed', 'canceled'].includes(row.status)
    && authorize(context, { permission: 'workorders.progress', resource }).allowed;
}

/** Recheck workspace and parent authority for the full file operation transaction. */
export async function withFileAuthorization<T>(
  db: Knex,
  identity: WorkspaceIdentity,
  enabled: readonly PermissionId[],
  request: FileAccessRequest,
  run: (trx: Knex.Transaction, context: AuthorizationContext, access: FileAccess) => Promise<T>,
): Promise<T> {
  z.uuid().parse(identity.workspaceId);
  z.uuid().parse(request.parent.id);
  if (request.action === 'read' || request.action === 'remove') z.uuid().parse(request.fileId);
  const write = request.action === 'upload' || request.action === 'remove';
  const authorizeCurrent = write ? withCurrentWorkspaceMutation : withCurrentWorkspaceRead;
  return authorizeCurrent(db, identity, enabled, async (trx, context) => {
    const canUpload = await parentCanChange(trx, context, request.parent);
    const canRemove = (uploadedByUserId: string) => canUpload
      && (['owner', 'admin', 'office'].includes(context.membership.role) || uploadedByUserId === context.userId);
    if (request.action === 'upload' && !canUpload) throw new AuthorizationAccessError();
    let file: BoundFile | null = null;
    if (request.action === 'read' || request.action === 'remove') {
      const query = trx('files').where({
        id: request.fileId, workspaceId: context.workspaceId,
        entityType: request.parent.kind, entityId: request.parent.id, deletedAt: null,
      });
      if (write) query.forUpdate();
      file = await query.first<BoundFile>('id', 'uploadedByUserId', 'status', 'name', 'mimeType',
        'thumbnailStorageKey', 'thumbnailEncryptedDekB64') ?? null;
      if (!file) throw new FileNotFoundError('File not found');
      if (request.action === 'remove' && !canRemove(file.uploadedByUserId)) throw new AuthorizationAccessError();
      if (request.action === 'read' && file.status !== 'ready') throw new FileStorageError('File is not ready');
    }
    return run(trx, context, { canUpload, canRemove, file });
  });
}
