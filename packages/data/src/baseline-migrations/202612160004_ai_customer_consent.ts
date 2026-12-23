import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.alterTable('oauthConsent', (table) => {
    table.jsonb('salesmoraCustomerGrants');
  });
}

export async function down() {
  throw new Error('AI Customers consent storage is a forward-only migration.');
}
