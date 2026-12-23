import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.createTable('invoiceDraftUpdateReceipts', (table) => {
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('submissionId').notNullable();
    table.text('actorId').references('id').inTable('users').onDelete('SET NULL');
    table.uuid('invoiceId');
    table.string('inputHash', 64).notNullable();
    table.integer('version').notNullable().checkPositive();
    table.timestamp('updatedAt', { useTz: true }).notNullable();
    table.primary(['workspaceId', 'submissionId']);
    table.index(['workspaceId', 'invoiceId']);
  });
  await db.raw(`ALTER TABLE "invoiceDraftUpdateReceipts" ADD CONSTRAINT invoice_draft_update_receipt_invoice_fk
    FOREIGN KEY ("workspaceId", "invoiceId") REFERENCES invoices ("workspaceId", id) ON DELETE SET NULL ("invoiceId")`);
  await db.raw('REVOKE ALL ON "invoiceDraftUpdateReceipts" FROM PUBLIC');
  const roles: string[] = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON "invoiceDraftUpdateReceipts" FROM ??', [role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT ON "invoiceDraftUpdateReceipts" TO salesmora_web');
}

export async function down() {
  throw new Error('AI invoice draft receipts are forward-only.');
}
