import type { Knex } from 'knex';

type Grant = { role: string; permission: string; scope: string };

export async function up(db: Knex) {
  await db.schema.createTable('workspaceQuickBooksSettings', table => {
    table.uuid('workspaceId').primary().references('id').inTable('workspaces').onDelete('CASCADE');
    table.boolean('enabled').notNullable();
    table.timestamp('updatedAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
  });
  await db.schema.createTable('invoiceQuickBooksExports', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable();
    table.uuid('invoiceId').notNullable();
    table.text('actorId').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.foreign(['workspaceId', 'invoiceId']).references(['workspaceId', 'invoiceId']).inTable('invoiceIssuances').onDelete('CASCADE');
    table.index(['workspaceId', 'invoiceId']);
  });
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', ['invoiceQuickBooksExports']);
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker']).pluck<string[]>('rolname');
  for (const role of roles) {
    await db.raw('REVOKE UPDATE, DELETE, TRUNCATE ON ?? FROM ??', ['invoiceQuickBooksExports', role]);
    await db.raw('GRANT SELECT, INSERT ON ?? TO ??', ['invoiceQuickBooksExports', role]);
  }
  await db.raw('ALTER TABLE admin."featureFlags" DROP CONSTRAINT featureFlags_id_check');
  await db.raw(`ALTER TABLE admin."featureFlags" ADD CONSTRAINT featureFlags_id_check
    CHECK ("id" IN ('chat.enabled', 'estimate.sharing.enabled', 'invoice.sharing.enabled', 'integrations.quickbooks.enabled'))`);
  await db.withSchema('admin').table('featureFlags').insert({
    id: 'integrations.quickbooks.enabled', defaultEnabled: false, enabled: false, owner: 'Product',
    description: 'Allows eligible paid workspaces to enable QuickBooks Online invoice CSV export.',
  });

  const workspaces = await db('workspacePolicies').orderBy('workspaceId').pluck<string[]>('workspaceId');
  for (const workspaceId of workspaces) {
    await db('workspaces').where({ id: workspaceId }).forUpdate().first('id');
    const policy = await db('workspacePolicies').where({ workspaceId }).forUpdate().first<{ revision: number }>('revision');
    if (!policy) throw new Error('Workspace policy disappeared during QuickBooks permission migration.');
    const before = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    const additions = ['owner', 'admin'].filter(role => before.some(grant => grant.role === role && grant.permission === 'invoices.read') &&
      !before.some(grant => grant.role === role && grant.permission === 'invoices.export'))
      .map(role => ({ workspaceId, role, permission: 'invoices.export', scope: 'workspace' }));
    if (!additions.length) continue;
    await db('workspaceRolePolicies').insert(additions);
    const after = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    await db('workspacePolicies').where({ workspaceId, revision: policy.revision })
      .update({ revision: policy.revision + 1, updatedAt: db.fn.now() });
    await db('authorizationAudit').insert({
      workspaceId, actorId: 'system:migration', action: 'migration.invoice-export-permission',
      beforeRevision: policy.revision, afterRevision: policy.revision + 1,
      beforePolicy: JSON.stringify({ workspaceId, revision: policy.revision, grants: before }),
      afterPolicy: JSON.stringify({ workspaceId, revision: policy.revision + 1, grants: after }),
    });
  }
}

export async function down() {
  throw new Error('QuickBooks invoice export migrations are forward-only.');
}
