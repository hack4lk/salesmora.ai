import type { Knex } from 'knex';

export async function up(db: Knex) {
  const connections = 'workspaceConstantContactConnections';
  const enrollments = 'constantContactEnrollments';
  await db.schema.alterTable(connections, table => {
    table.boolean('enabled').notNullable().defaultTo(false);
    table.check('NOT enabled OR "listId" IS NOT NULL', [], 'constant_contact_enabled_requires_list');
  });
  await db.schema.createTable(enrollments, table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable();
    table.uuid('customerId').notNullable();
    table.foreign(['workspaceId', 'customerId']).references(['workspaceId', 'id']).inTable('customers').onDelete('CASCADE');
    table.uuid('consentId').notNullable().references('id').inTable('customerEmailMarketingConsents').onDelete('CASCADE');
    table.uuid('connectionRevision').notNullable();
    table.uuid('listId').notNullable();
    table.text('trigger').notNullable();
    table.uuid('sourceId').notNullable();
    table.text('status').notNullable().defaultTo('queued');
    table.integer('attempts').notNullable().defaultTo(0);
    table.timestamp('availableAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.check("status IN ('queued', 'complete', 'skipped', 'cancelled', 'failed')");
    table.check("trigger IN ('first-job-created', 'customer-created')");
    table.unique(['workspaceId', 'listId', 'trigger', 'sourceId'], { indexName: 'constant_contact_enrollment_event' });
  });
  await db.raw(`CREATE INDEX constant_contact_enrollments_ready ON "constantContactEnrollments" ("availableAt", id) WHERE status = 'queued'`);
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', [enrollments]);
  for (const role of roles) await db.raw('REVOKE ALL ON ?? FROM ??', [enrollments, role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT ON ?? TO salesmora_web', [enrollments]);
  if (roles.includes('salesmora_worker')) {
    await db.raw('GRANT SELECT, INSERT, UPDATE ON ?? TO salesmora_worker', [enrollments]);
    await db.raw('GRANT SELECT, UPDATE ON ?? TO salesmora_worker', [connections]);
  }
}

export async function down() {
  throw new Error('Constant Contact enrollment migrations are forward-only.');
}
