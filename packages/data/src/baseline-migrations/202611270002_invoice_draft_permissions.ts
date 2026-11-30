import type { Knex } from 'knex';

const invoicePermissions = ['invoices.read', 'invoices.create', 'invoices.update'] as const;
type Grant = { role: string; permission: string; scope: string };

export async function up(db: Knex) {
  const workspaces = await db('workspacePolicies').orderBy('workspaceId').pluck<string[]>('workspaceId');
  for (const workspaceId of workspaces) {
    await db('workspaces').where({ id: workspaceId }).forUpdate().first('id');
    const policy = await db('workspacePolicies').where({ workspaceId }).forUpdate().first<{ revision: number }>('revision');
    if (!policy) throw new Error('Workspace policy disappeared during invoice permission upgrade.');
    const before = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    if (before.some(grant => invoicePermissions.some(permission => permission === grant.permission))) continue;
    const additions = (['owner', 'admin'] as const).flatMap(role => invoicePermissions
      .map(permission => ({ role, permission, scope: 'workspace' })));
    await db('workspaceRolePolicies').insert(additions.map(grant => ({ workspaceId, ...grant })));
    const after = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    await db('workspacePolicies').where({ workspaceId, revision: policy.revision })
      .update({ revision: policy.revision + 1, updatedAt: db.fn.now() });
    await db('authorizationAudit').insert({
      workspaceId, actorId: 'system:migration', action: 'migration.invoice-draft-permissions',
      beforeRevision: policy.revision, afterRevision: policy.revision + 1,
      beforePolicy: JSON.stringify({ workspaceId, revision: policy.revision, grants: before }),
      afterPolicy: JSON.stringify({ workspaceId, revision: policy.revision + 1, grants: after }),
    });
  }
}

export async function down() {
  throw new Error('Invoice Draft permission migrations are forward-only.');
}
