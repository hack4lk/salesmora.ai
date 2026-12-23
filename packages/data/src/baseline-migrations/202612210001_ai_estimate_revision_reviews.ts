import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.createTable('aiEstimateRevisionReviews', table => {
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('id').notNullable();
    table.text('actorId').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.uuid('estimateId').notNullable().references('id').inTable('estimates').onDelete('CASCADE');
    table.integer('estimateVersion').notNullable().checkPositive();
    table.string('snapshotHash', 64).notNullable();
    table.string('reviewHash', 64).notNullable();
    table.timestamp('expiresAt', { useTz: true }).notNullable();
    table.primary(['workspaceId', 'id']);
    table.index(['estimateId']);
    table.index(['actorId']);
  });
  await db.raw('REVOKE ALL ON "aiEstimateRevisionReviews" FROM PUBLIC');
  const roles: string[] = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON "aiEstimateRevisionReviews" FROM ??', [role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT ON "aiEstimateRevisionReviews" TO salesmora_web');
}

export async function down() {
  throw new Error('AI Estimate revision reviews are forward-only.');
}
