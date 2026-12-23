import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.createTable('workflowPauseReceipts', table => {
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('submissionId').notNullable();
    table.text('actorId').references('id').inTable('users').onDelete('SET NULL');
    table.uuid('workflowId').notNullable();
    table.integer('version').notNullable().checkPositive();
    table.primary(['workspaceId', 'submissionId']);
    table.index(['workspaceId', 'workflowId']);
    table.foreign(['workspaceId', 'workflowId']).references(['workspaceId', 'id']).inTable('workflows').onDelete('CASCADE');
  });
  await db.raw('REVOKE ALL ON "workflowPauseReceipts" FROM PUBLIC');
  const roles: string[] = await db('pg_roles')
    .whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck('rolname');
  for (const role of roles) await db.raw('REVOKE ALL ON "workflowPauseReceipts" FROM ??', [role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT ON "workflowPauseReceipts" TO salesmora_web');
}

export async function down() {
  throw new Error('AI workflow pause receipts are forward-only.');
}
