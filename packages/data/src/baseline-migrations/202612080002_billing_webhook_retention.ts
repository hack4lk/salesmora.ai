import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  // Retain the webhook receipt and its deduplication ID after a workspace is purged.
  await db.raw(`
    ALTER TABLE public."billingWebhookEvents"
      DROP CONSTRAINT billingwebhookevents_workspaceid_foreign,
      ADD CONSTRAINT billingwebhookevents_workspaceid_foreign
        FOREIGN KEY ("workspaceId") REFERENCES public."workspaceSubscriptions" ("workspaceId")
        ON DELETE SET NULL
  `);
}

export async function down() {
  throw new Error('Billing webhook retention is a forward-only migration.');
}
