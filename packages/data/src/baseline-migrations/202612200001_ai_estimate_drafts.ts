import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.alterTable('oauthConsent', (table) => {
    table.jsonb('salesmoraModuleGrants');
  });
  await db.raw(`
    ALTER TABLE estimate_operation_receipts
      DROP CONSTRAINT estimate_operation_receipts_check,
      ADD CONSTRAINT estimate_operation_receipts_check CHECK (
        operation IN ('create','send','publish','resend','decision','convert','void','revise','archive','restore','update')
        AND "inputHash" ~ '^[0-9a-f]{64}$' AND version > 0
      )
  `);
}

export async function down() {
  throw new Error('AI estimate draft consent and receipts are forward-only.');
}
