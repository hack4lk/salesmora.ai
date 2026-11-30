import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('invoiceEstimateConversions', table => {
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.integer('estimateNumber').notNullable();
    table.uuid('estimateId').notNullable();
    table.integer('estimateRevision').notNullable();
    table.integer('estimateVersion').notNullable();
    table.string('snapshotHash', 64).notNullable();
    table.uuid('invoiceId');
    table.primary(['workspaceId', 'estimateNumber']);
    table.unique(['workspaceId', 'invoiceId']);
    table.check(`"estimateNumber" > 0 AND "estimateRevision" > 0 AND "estimateVersion" > 0
      AND "snapshotHash" ~ '^[0-9a-f]{64}$'`);
  });
  await db.raw(`ALTER TABLE "invoiceEstimateConversions" ADD CONSTRAINT invoice_conversion_invoice_fk
    FOREIGN KEY ("workspaceId", "invoiceId") REFERENCES invoices ("workspaceId", id)
    ON DELETE SET NULL ("invoiceId")`);
  await db.schema.createTable('invoiceConversionReceipts', table => {
    table.uuid('id').primary().defaultTo(db.raw('gen_random_uuid()'));
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('submissionId').notNullable();
    table.text('actorId').references('id').inTable('users').onDelete('SET NULL');
    table.string('inputHash', 64).notNullable();
    table.text('outcome').notNullable();
    table.uuid('invoiceId');
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.unique(['workspaceId', 'actorId', 'submissionId']);
    table.index(['workspaceId', 'submissionId']);
    table.check(`"inputHash" ~ '^[0-9a-f]{64}$' AND outcome IN ('created', 'duplicate', 'cancelled')
      AND (outcome = 'created' OR "invoiceId" IS NULL)`);
  });
  await db.raw(`ALTER TABLE "invoiceConversionReceipts" ADD CONSTRAINT invoice_conversion_receipt_invoice_fk
    FOREIGN KEY ("workspaceId", "invoiceId") REFERENCES invoices ("workspaceId", id)
    ON DELETE SET NULL ("invoiceId")`);
  for (const table of ['invoiceEstimateConversions', 'invoiceConversionReceipts']) {
    await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
    const roles = await db('pg_roles')
      .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker']).pluck<string[]>('rolname');
    for (const role of roles) {
      await db.raw('REVOKE UPDATE, DELETE, TRUNCATE ON ?? FROM ??', [table, role]);
      await db.raw('GRANT SELECT, INSERT ON ?? TO ??', [table, role]);
    }
  }
}

export async function down() {
  throw new Error('Invoice conversion migrations are forward-only.');
}
