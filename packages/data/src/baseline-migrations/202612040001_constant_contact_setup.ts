import type { Knex } from 'knex';

export async function up(db: Knex) {
  const name = 'workspaceConstantContactConnections';
  await db.schema.createTable(name, table => {
    table.uuid('workspaceId').primary().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('revision').notNullable();
    table.text('credential').notNullable();
    table.uuid('listId');
    table.text('listName');
    table.text('trigger');
    table.check("trigger IN ('first-job-created', 'customer-created')");
    table.check('("listId" IS NULL) = ("listName" IS NULL) AND ("listId" IS NULL) = (trigger IS NULL)');
  });
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [name]);
  for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [name, role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT, UPDATE, DELETE ON ?? TO salesmora_web', [name]);
}

export async function down() {
  throw new Error('Constant Contact setup migrations are forward-only.');
}
