import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.alterTable('workspaceSlackConnections', table => {
    table.jsonb('alertKinds').notNullable().defaultTo('["captured-lead","google-calendar-failed"]');
  });
  await db.schema.alterTable('slackIntegrationDeliveries', table => {
    table.uuid('recordId');
  });
}

export async function down() {
  throw new Error('Slack alert preferences migrations are forward-only.');
}
