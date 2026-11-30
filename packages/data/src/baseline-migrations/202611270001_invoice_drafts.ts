import type { Knex } from 'knex';

export async function up(db: Knex) {
  await db.schema.createTable('invoices', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable().references('id').inTable('workspaces').onDelete('CASCADE');
    table.uuid('customerId').notNullable();
    table.text('parentType').notNullable();
    table.uuid('leadId');
    table.uuid('jobId');
    table.text('ownerId').references('id').inTable('users').onDelete('SET NULL');
    table.text('name').notNullable();
    for (const field of ['recipientName', 'recipientEmail', 'serviceAddress', 'scope', 'message',
      'paymentTerms', 'termsNote', 'internalNotes', 'paymentLink']) table.text(field).notNullable().defaultTo('');
    table.date('issueDate');
    table.date('dueDate');
    table.text('discountType').notNullable().defaultTo('none');
    table.decimal('discountValue', 12, 3).notNullable().defaultTo(0);
    table.integer('taxRateMilliPercent').notNullable().defaultTo(0);
    for (const field of ['subtotalCents', 'discountCents', 'taxCents', 'totalCents']) table.bigint(field);
    table.integer('version').notNullable().defaultTo(1);
    table.uuid('submissionId').notNullable();
    table.string('submissionHash', 64).notNullable();
    table.text('createdBy').references('id').inTable('users').onDelete('SET NULL');
    table.timestamp('createdAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('updatedAt', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.unique(['workspaceId', 'id']);
    table.unique(['workspaceId', 'submissionId']);
    table.foreign(['workspaceId', 'customerId']).references(['workspaceId', 'id']).inTable('customers');
    table.foreign(['workspaceId', 'leadId']).references(['workspaceId', 'id']).inTable('leads');
    table.foreign(['workspaceId', 'jobId']).references(['workspaceId', 'id']).inTable('jobs');
    for (const fields of [['workspaceId', 'customerId'], ['workspaceId', 'leadId'], ['workspaceId', 'jobId'],
      ['workspaceId', 'updatedAt', 'id']]) table.index(fields);
    table.check(`("parentType" = 'customer' AND "leadId" IS NULL AND "jobId" IS NULL)
      OR ("parentType" = 'lead' AND "leadId" IS NOT NULL AND "jobId" IS NULL)
      OR ("parentType" = 'job' AND "jobId" IS NOT NULL AND "leadId" IS NULL)`, [], 'invoices_parent_check');
    table.check(`version > 0 AND "discountType" IN ('none','percent','amount') AND "discountValue" >= 0
      AND "taxRateMilliPercent" BETWEEN 0 AND 100000 AND "submissionHash" ~ '^[0-9a-f]{64}$'`);
    table.check(`char_length(name) BETWEEN 1 AND 120 AND char_length("recipientName") <= 200
      AND char_length("recipientEmail") <= 254 AND char_length("serviceAddress") <= 500
      AND char_length(scope) <= 5000 AND char_length(message) <= 2000 AND char_length("paymentTerms") <= 500
      AND char_length("termsNote") <= 5000 AND char_length("internalNotes") <= 5000 AND char_length("paymentLink") <= 2048`);
    table.check(`("subtotalCents" IS NULL OR "subtotalCents" BETWEEN 0 AND 1000000000)
      AND ("discountCents" IS NULL OR "discountCents" >= 0)
      AND ("taxCents" IS NULL OR "taxCents" >= 0) AND ("totalCents" IS NULL OR "totalCents" >= 0)`);
  });

  await db.schema.createTable('invoice_items', table => {
    table.uuid('id').primary();
    table.uuid('workspaceId').notNullable();
    table.uuid('invoiceId').notNullable();
    table.integer('position').notNullable();
    table.uuid('catalogId');
    table.text('catalogName');
    table.text('unit');
    table.text('sku');
    table.text('description').notNullable();
    table.decimal('quantity', 12, 3).notNullable();
    table.integer('unitPriceCents').notNullable();
    table.boolean('taxable').notNullable();
    table.boolean('included').notNullable();
    table.bigint('amountCents').notNullable();
    table.unique(['workspaceId', 'invoiceId', 'position']);
    table.foreign(['workspaceId', 'invoiceId']).references(['workspaceId', 'id']).inTable('invoices').onDelete('CASCADE');
    table.check(`position BETWEEN 0 AND 99 AND quantity > 0 AND "unitPriceCents" BETWEEN 0 AND 100000000
      AND (("unitPriceCents" = 0 AND included) OR ("unitPriceCents" > 0 AND NOT included))
      AND "amountCents" BETWEEN 0 AND 1000000000 AND char_length(description) BETWEEN 1 AND 200`);
  });
  await db.raw(`ALTER TABLE invoice_items ADD CONSTRAINT invoice_items_catalog_fk
    FOREIGN KEY ("workspaceId","catalogId") REFERENCES "materialCatalog" ("workspaceId","id")
    ON DELETE SET NULL ("catalogId")`);
}

export async function down() {
  throw new Error('Invoice Draft migrations are forward-only.');
}
