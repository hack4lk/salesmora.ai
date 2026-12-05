import type { Knex } from 'knex';

export async function up(db: Knex) {
  const name = 'workspaceSquareConnections';
  await db.schema.createTable(name, table => {
    table.uuid('workspaceId').primary().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('revision').notNullable();
    table.text('credential').notNullable();
    table.text('merchantId').notNullable();
    table.text('merchantName').notNullable();
    table.text('locationId');
    table.text('locationName');
    table.check('("locationId" IS NULL) = ("locationName" IS NULL)');
  });
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [name]);
  for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [name, role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT, UPDATE, DELETE ON ?? TO salesmora_web', [name]);
}

export async function down() {
  throw new Error('Square setup migrations are forward-only.');
}
