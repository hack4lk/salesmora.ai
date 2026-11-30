import type { Knex } from 'knex';

type Grant = { role: string; permission: string; scope: string };

export async function up(db: Knex) {
  await db.schema.createTable('workspaceInvoiceCounters', table => {
    table.uuid('workspaceId').primary().references('id').inTable('workspaces').onDelete('CASCADE');
    table.integer('lastNumber').notNullable();
    table.check('"lastNumber" > 0');
  });
  await db.schema.createTable('invoiceIssuances', table => {
    table.uuid('workspaceId').notNullable();
    table.uuid('invoiceId').notNullable();
    table.integer('number').notNullable();
    table.integer('draftVersion').notNullable();
    table.jsonb('snapshot').notNullable();
    table.string('snapshotHash', 64).notNullable();
    table.string('reviewHash', 64).notNullable();
    table.string('requestHash', 64).notNullable();
    table.uuid('submissionId').notNullable();
    table.text('actorId').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('issuedAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.primary(['workspaceId', 'invoiceId']);
    table.unique(['workspaceId', 'number']);
    table.unique(['workspaceId', 'actorId', 'submissionId']);
    table.foreign(['workspaceId', 'invoiceId']).references(['workspaceId', 'id']).inTable('invoices').onDelete('CASCADE');
    table.check(`number > 0 AND "draftVersion" > 0 AND "snapshotHash" ~ '^[0-9a-f]{64}$'
      AND "reviewHash" ~ '^[0-9a-f]{64}$' AND "requestHash" ~ '^[0-9a-f]{64}$'`);
  });
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', ['invoiceIssuances']);
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker']).pluck<string[]>('rolname');
  for (const role of roles) {
    await db.raw('REVOKE UPDATE, DELETE, TRUNCATE ON ?? FROM ??', ['invoiceIssuances', role]);
    await db.raw('GRANT SELECT, INSERT ON ?? TO ??', ['invoiceIssuances', role]);
  }
  await provisionInvoiceIssuancePermissions(db);
}

export async function provisionInvoiceIssuancePermissions(db: Knex) {
  const workspaces = await db('workspacePolicies').orderBy('workspaceId').pluck<string[]>('workspaceId');
  for (const workspaceId of workspaces) {
    await db('workspaces').where({ id: workspaceId }).forUpdate().first('id');
    const policy = await db('workspacePolicies').where({ workspaceId }).forUpdate().first<{ revision: number }>('revision');
    if (!policy) throw new Error('Workspace policy disappeared during invoice issuance upgrade.');
    const before = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    const additions = (['owner', 'admin'] as const).filter(role =>
      before.some(grant => grant.role === role && grant.permission === 'invoices.read') &&
      !before.some(grant => grant.role === role && grant.permission === 'invoices.issue'))
      .map(role => ({ workspaceId, role, permission: 'invoices.issue', scope: 'workspace' }));
    if (!additions.length) continue;
    await db('workspaceRolePolicies').insert(additions);
    const after = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    await db('workspacePolicies').where({ workspaceId, revision: policy.revision })
      .update({ revision: policy.revision + 1, updatedAt: db.fn.now() });
    await db('authorizationAudit').insert({
      workspaceId, actorId: 'system:migration', action: 'migration.invoice-issuance-permissions',
      beforeRevision: policy.revision, afterRevision: policy.revision + 1,
      beforePolicy: JSON.stringify({ workspaceId, revision: policy.revision, grants: before }),
      afterPolicy: JSON.stringify({ workspaceId, revision: policy.revision + 1, grants: after }),
    });
  }
}

export async function down() {
  throw new Error('Invoice issuance migrations are forward-only.');
}
