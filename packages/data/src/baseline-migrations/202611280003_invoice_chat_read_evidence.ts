import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.alterTable("chatTurns", table => {
    table.jsonb("invoiceReadEvidence");
  });
  await db.raw(`ALTER TABLE "chatTurns" ADD CONSTRAINT chat_invoice_read_evidence
    CHECK ("invoiceReadEvidence" IS NULL OR
      (jsonb_typeof("invoiceReadEvidence") = 'object' AND
       jsonb_typeof("invoiceReadEvidence"->'ids') = 'array' AND
       jsonb_array_length("invoiceReadEvidence"->'ids') <= 50))`);
}

export async function down() {
  throw new Error("Invoice assistant evidence migrations are forward-only.");
}
