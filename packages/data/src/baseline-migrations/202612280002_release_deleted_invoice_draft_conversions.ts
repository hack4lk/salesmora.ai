import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  const { rows: [{ schema }] } = await db.raw<{ rows: { schema: string }[] }>("SELECT current_schema() AS schema");
  const release = `${schema}.release_deleted_invoice_draft_conversion`;
  await db.raw(`
    CREATE FUNCTION ??() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM ?? WHERE "workspaceId" = OLD."workspaceId" AND "invoiceId" = OLD.id
      ) THEN
        DELETE FROM ?? WHERE "workspaceId" = OLD."workspaceId" AND "invoiceId" = OLD.id;
      END IF;
      RETURN OLD;
    END $$
  `, [release, `${schema}.invoiceIssuances`, `${schema}.invoiceEstimateConversions`]);
  await db.raw("REVOKE ALL ON FUNCTION ??() FROM PUBLIC", [release]);
  // Keep the conversion binding when an issued invoice is removed during administrative cleanup.
  await db.raw(`CREATE TRIGGER release_deleted_invoice_draft_conversion
    BEFORE DELETE ON ?? FOR EACH ROW EXECUTE FUNCTION ??()`, [`${schema}.invoices`, release]);
}

export async function down() {
  throw new Error("Invoice draft conversion release is forward-only.");
}
