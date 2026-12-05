import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('customerJobHistory', table => {
    table.uuid('workspaceId').notNullable();
    table.uuid('customerId').notNullable();
    table.primary(['workspaceId', 'customerId']);
    table.foreign(['workspaceId', 'customerId']).references(['workspaceId', 'id']).inTable('customers').onDelete('CASCADE');
  });
  await db.raw(`INSERT INTO "customerJobHistory" ("workspaceId", "customerId")
    SELECT DISTINCT j."workspaceId", j."customerId" FROM jobs j
    JOIN customers c ON c."workspaceId" = j."workspaceId" AND c.id = j."customerId"`);

  await db.schema.createTable('mailchimpEnrollments', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable();
    table.uuid('customerId').notNullable();
    table.foreign(['workspaceId', 'customerId']).references(['workspaceId', 'id']).inTable('customers').onDelete('CASCADE');
    table.uuid('consentId').notNullable().references('id').inTable('customerEmailMarketingConsents').onDelete('CASCADE');
    table.uuid('connectionRevision').notNullable();
    table.text('audienceId').notNullable();
    table.text('trigger').notNullable();
    table.uuid('sourceId').notNullable();
    table.text('status').notNullable().defaultTo('queued');
    table.integer('attempts').notNullable().defaultTo(0);
    table.timestamp('availableAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.check("status IN ('queued', 'complete', 'cancelled', 'failed')");
    table.check("trigger IN ('first-job-created', 'customer-created')");
    table.unique(['workspaceId', 'audienceId', 'trigger', 'sourceId']);
  });
  await db.raw(`CREATE INDEX mailchimp_enrollments_ready ON "mailchimpEnrollments" ("availableAt", id) WHERE status = 'queued'`);
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  for (const table of ['customerJobHistory', 'mailchimpEnrollments']) {
    await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [table]);
    for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [table, role]);
  }
  if (roles.includes('salesmora_web')) {
    await db.raw('GRANT SELECT, INSERT ON "customerJobHistory", "mailchimpEnrollments" TO salesmora_web');
  }
  if (roles.includes('salesmora_worker')) {
    await db.raw('GRANT SELECT, INSERT ON "customerJobHistory" TO salesmora_worker');
    await db.raw('GRANT SELECT, INSERT, UPDATE ON "mailchimpEnrollments" TO salesmora_worker');
    await db.raw('GRANT SELECT ON "workspaceMailchimpConnections" TO salesmora_worker');
  }
}

export async function down() {
  throw new Error('Mailchimp enrollment migrations are forward-only.');
}
