import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('workspaceMailchimpConnections', table => {
    table.uuid('workspaceId').primary().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('revision').notNullable();
    table.text('credential').notNullable();
    table.text('accountId').notNullable();
    table.text('accountName').notNullable();
    table.boolean('enabled').notNullable().defaultTo(false);
    table.text('audienceId');
    table.text('audienceName');
    table.text('trigger');
    table.check("trigger IN ('first-job-created', 'customer-created')");
    table.check('("audienceId" IS NULL) = ("audienceName" IS NULL) AND ("audienceId" IS NULL) = (trigger IS NULL)');
    table.check('NOT enabled OR "audienceId" IS NOT NULL');
  });
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  await db.raw('REVOKE ALL ON "workspaceMailchimpConnections" FROM PUBLIC');
  for (const role of roles) await db.raw('REVOKE ALL ON "workspaceMailchimpConnections" FROM ??', [role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT, UPDATE, DELETE ON "workspaceMailchimpConnections" TO salesmora_web');
}

export async function down() {
  throw new Error('Mailchimp setup migrations are forward-only.');
}
