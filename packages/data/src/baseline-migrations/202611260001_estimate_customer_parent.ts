import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.raw(`ALTER TABLE estimates
    DROP CONSTRAINT estimates_check,
    ADD CONSTRAINT estimates_parent_context_check CHECK (
      ("parentType" = 'lead' AND "leadId" IS NOT NULL AND "jobId" IS NULL)
      OR ("parentType" = 'job' AND "jobId" IS NOT NULL AND "leadId" IS NULL)
      OR ("parentType" = 'customer' AND "customerId" IS NOT NULL AND "leadId" IS NULL AND "jobId" IS NULL)
    )`);
  await db.raw(`CREATE INDEX estimates_customer_context_index ON estimates ("workspaceId", "customerId")`);
}

export async function down() {
  throw new Error('Estimate customer-parent migrations are forward-only.');
}
