import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('customerEmailMarketingConsents', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable();
    table.uuid('customerId').notNullable();
    table.foreign(['workspaceId', 'customerId']).references(['workspaceId', 'id']).inTable('customers').onDelete('CASCADE');
    table.text('email').notNullable();
    table.text('source').notNullable();
    table.text('noticeVersion').notNullable();
    table.text('recordedBy').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('recordedAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.text('revokedBy').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('revokedAt', { useTz: true });
    table.check("length(email) BETWEEN 1 AND 254 AND email = lower(btrim(email))");
    table.check("source IN ('customer-create', 'customer-profile')");
  });
  await db.raw('CREATE UNIQUE INDEX customer_email_marketing_active ON "customerEmailMarketingConsents" ("workspaceId","customerId",email) WHERE "revokedAt" IS NULL');
  const roles = await db('pg_roles').whereIn('rolname', ['salesmora_runtime', 'salesmora_web', 'salesmora_worker', 'salesmora_admin_app']).pluck<string[]>('rolname');
  await db.raw('REVOKE ALL ON "customerEmailMarketingConsents" FROM PUBLIC');
  for (const role of roles) await db.raw('REVOKE ALL ON "customerEmailMarketingConsents" FROM ??', [role]);
  if (roles.includes('salesmora_web')) await db.raw('GRANT SELECT, INSERT, UPDATE ON "customerEmailMarketingConsents" TO salesmora_web');
  if (roles.includes('salesmora_worker')) await db.raw('GRANT SELECT ON "customerEmailMarketingConsents" TO salesmora_worker');
}

export async function down() {
  throw new Error('Customer marketing consent migrations are forward-only.');
}
