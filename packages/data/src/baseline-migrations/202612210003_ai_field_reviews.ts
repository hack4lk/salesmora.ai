import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.createTable('aiFieldReviews', table => {
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('id').notNullable();
    table.text('actorId').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.jsonb('operation').notNullable();
    table.string('reviewHash', 64).notNullable();
    table.timestamp('expiresAt', { useTz: true }).notNullable();
    table.jsonb('result');
    table.primary(['workspaceId', 'id']);
    table.index(['actorId']);
  });
  await db.raw('REVOKE ALL ON "aiFieldReviews" FROM PUBLIC');
  const roles: string[] = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON "aiFieldReviews" FROM ??', [role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT, UPDATE (result) ON "aiFieldReviews" TO salesmora_web');
}

export async function down() {
  throw new Error('AI field reviews are forward-only.');
}
