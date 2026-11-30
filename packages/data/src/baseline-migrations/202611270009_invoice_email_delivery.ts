import type { Knex } from 'knex';

type Grant = { role: string; permission: string; scope: string };

export async function provisionInvoiceEmailPermissions(db: Knex) {
  const workspaces = await db('workspacePolicies').orderBy('workspaceId').pluck<string[]>('workspaceId');
  for (const workspaceId of workspaces) {
    await db('workspaces').where({ id: workspaceId }).forUpdate().first('id');
    const policy = await db('workspacePolicies').where({ workspaceId }).forUpdate()
      .first<{ revision: number }>('revision');
    if (!policy) throw new Error('Workspace policy disappeared during invoice delivery upgrade.');
    const before = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    const additions = (['owner', 'admin'] as const)
      .filter(role => !before.some(grant => grant.role === role && grant.permission === 'invoices.send'))
      .map(role => ({ workspaceId, role, permission: 'invoices.send', scope: 'workspace' }));
    if (!additions.length) continue;

    await db('workspaceRolePolicies').insert(additions);
    const after = await db('workspaceRolePolicies').where({ workspaceId })
      .select<Grant[]>('role', 'permission', 'scope').orderBy(['role', 'permission']);
    await db('workspacePolicies').where({ workspaceId, revision: policy.revision })
      .update({ revision: policy.revision + 1, updatedAt: db.fn.now() });
    await db('authorizationAudit').insert({
      workspaceId,
      actorId: 'system:migration',
      action: 'migration.invoice-email-permission',
      beforeRevision: policy.revision,
      afterRevision: policy.revision + 1,
      beforePolicy: JSON.stringify({ workspaceId, revision: policy.revision, grants: before }),
      afterPolicy: JSON.stringify({ workspaceId, revision: policy.revision + 1, grants: after }),
    });
  }
}

export async function up(db: Knex) {
  await db.schema.createTable('invoiceDeliveries', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable();
    table.uuid('invoiceId').notNullable();
    table.text('requestedBy').references('id').inTable('users').onDelete('SET NULL');
    table.text('recipient').notNullable();
    table.string('recipientHash', 64).notNullable();
    table.text('subject').notNullable();
    table.string('status', 16).notNullable().defaultTo('queued');
    table.string('idempotencyKey', 64).notNullable();
    table.string('requestHash', 64).notNullable();
    table.integer('attemptCount').notNullable().defaultTo(0);
    table.timestamp('queuedAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('nextAttemptAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('sentAt', { useTz: true });
    table.timestamp('failedAt', { useTz: true });
    table.text('providerMessageId');
    table.string('failureCode', 20);
    table.unique(['workspaceId', 'idempotencyKey']);
    table.foreign(['workspaceId', 'invoiceId'])
      .references(['workspaceId', 'invoiceId']).inTable('invoiceIssuances').onDelete('CASCADE');
    table.index(['workspaceId', 'invoiceId', 'queuedAt']);
    table.index(['status', 'nextAttemptAt']);
    table.check(`"recipient" <> '' AND char_length("recipient") <= 254
      AND "recipientHash" ~ '^[0-9a-f]{64}$' AND char_length("subject") BETWEEN 1 AND 240`);
    table.check(`"status" IN ('queued', 'sent', 'failed')
      AND "attemptCount" BETWEEN 0 AND 5
      AND "requestHash" ~ '^[0-9a-f]{64}$'
      AND ("failureCode" IS NULL OR "failureCode" IN ('authorization', 'inactive', 'invalid', 'transport'))
      AND (("status" = 'queued' AND "sentAt" IS NULL AND "failedAt" IS NULL)
        OR ("status" = 'sent' AND "sentAt" IS NOT NULL AND "failedAt" IS NULL
          AND "providerMessageId" IS NOT NULL)
        OR ("status" = 'failed' AND "failedAt" IS NOT NULL AND "sentAt" IS NULL))`);
  });
  await db.raw(`CREATE UNIQUE INDEX invoice_deliveries_one_queued_per_invoice
    ON "invoiceDeliveries" ("workspaceId", "invoiceId") WHERE status = 'queued'`);
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', ['invoiceDeliveries']);

  const roles = await db('pg_roles')
    .whereIn('rolname', [
      'salesmora_runtime',
      'salesmora_web',
      'salesmora_worker',
      'salesmora_admin_app',
    ])
    .pluck<string[]>('rolname');
  for (const role of roles) {
    if (role === 'salesmora_admin_app') {
      await db.raw('REVOKE ALL ON ?? FROM ??', ['invoiceDeliveries', role]);
      continue;
    }
    await db.raw('REVOKE DELETE, TRUNCATE ON ?? FROM ??', ['invoiceDeliveries', role]);
    await db.raw('GRANT SELECT, INSERT, UPDATE ON ?? TO ??', ['invoiceDeliveries', role]);
  }
  await provisionInvoiceEmailPermissions(db);
}

export async function down() {
  throw new Error('Invoice email-delivery migrations are forward-only.');
}
