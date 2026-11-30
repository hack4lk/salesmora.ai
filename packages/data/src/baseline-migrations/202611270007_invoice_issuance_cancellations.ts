import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('invoiceIssuanceCancellations', table => {
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.text('actorId').references('id').inTable('users').onDelete('SET NULL');
    table.uuid('submissionId').notNullable();
    table.string('requestHash', 64).notNullable();
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.unique(['workspaceId', 'actorId', 'submissionId']);
    table.check(`"requestHash" ~ '^[0-9a-f]{64}$'`);
  });
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', ['invoiceIssuanceCancellations']);
  const roles = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker']).pluck<string[]>('rolname');
  for (const role of roles) {
    await db.raw('REVOKE UPDATE, DELETE, TRUNCATE ON ?? FROM ??', ['invoiceIssuanceCancellations', role]);
    await db.raw('GRANT SELECT, INSERT ON ?? TO ??', ['invoiceIssuanceCancellations', role]);
  }
}

export async function down() {
  throw new Error('Invoice issuance cancellation migrations are forward-only.');
}
