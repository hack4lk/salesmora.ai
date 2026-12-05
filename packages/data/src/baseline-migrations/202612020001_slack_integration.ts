import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('workspaceSlackConnections', table => {
    table.uuid('workspaceId').primary().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('revision').notNullable();
    table.text('credential').notNullable();
    table.text('teamName').notNullable();
    table.text('channelId').notNullable();
    table.text('channelName').notNullable();
    table.boolean('enabled').notNullable().defaultTo(false);
    table.boolean('reconnect').notNullable().defaultTo(false);
    table.timestamp('lastTestAt', { useTz: true });
    table.timestamp('retryAfter', { useTz: true });
  });
  await db.schema.createTable('slackIntegrationDeliveries', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('connectionRevision').notNullable();
    table.text('kind').notNullable();
    table.text('sourceKey').notNullable();
    table.text('reference').notNullable();
    table.uuid('leadId');
    table.text('status').notNullable().defaultTo('queued');
    table.text('failure');
    table.integer('attempts').notNullable().defaultTo(0);
    table.timestamp('availableAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('startedAt', { useTz: true });
    table.timestamp('sentAt', { useTz: true });
    table.unique(['workspaceId', 'kind', 'sourceKey']);
    table.index(['status', 'availableAt']);
    table.index(['workspaceId', 'connectionRevision', 'status']);
  });
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  for (const table of ['workspaceSlackConnections', 'slackIntegrationDeliveries']) {
    await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
    for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [table, role]);
  }
  if (roles.includes('salesmora_web')) {
    await db.raw('GRANT SELECT, INSERT, UPDATE, DELETE ON "workspaceSlackConnections" TO salesmora_web');
    await db.raw('GRANT SELECT, INSERT, UPDATE ON "slackIntegrationDeliveries" TO salesmora_web');
  }
  if (roles.includes('salesmora_worker')) {
    await db.raw('GRANT SELECT, UPDATE ON "workspaceSlackConnections" TO salesmora_worker');
    await db.raw('GRANT SELECT, INSERT, UPDATE ON "slackIntegrationDeliveries" TO salesmora_worker');
  }
}

export async function down() {
  throw new Error('Slack integration migrations are forward-only.');
}
