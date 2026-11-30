import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('invoiceCreationCancellations', table => {
    table.uuid('id').primary().defaultTo(db.raw('gen_random_uuid()'));
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.text('actorId').references('id').inTable('users').onDelete('SET NULL');
    table.uuid('submissionId').notNullable();
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.unique(['workspaceId', 'actorId', 'submissionId']);
  });
  await db.raw('REVOKE ALL ON "invoiceCreationCancellations" FROM PUBLIC');
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker']).pluck<string[]>('rolname');
  for (const role of roles) {
    await db.raw('REVOKE UPDATE, DELETE, TRUNCATE ON "invoiceCreationCancellations" FROM ??', [role]);
    await db.raw('GRANT SELECT, INSERT ON "invoiceCreationCancellations" TO ??', [role]);
  }
}

export async function down() {
  throw new Error('Invoice creation cancellation migrations are forward-only.');
}
