import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.raw(`ALTER TABLE "reportExportAudit" DROP CONSTRAINT report_export_audit_scope_check`);
  await db.raw(`ALTER TABLE "reportExportAudit" ADD CONSTRAINT report_export_audit_scope_check CHECK (
    (report IN ('leads','sources','jobs','team','estimates','activity','financial','overview')
      AND scope IN ('workspace','assigned')
      OR report = 'calendar' AND scope IN ('workspace','own')
      OR report = 'invoices' AND scope = 'workspace') AND
    outcome IN ('started','completed','failed','rejected') AND
    count >= 0 AND "rowsSent" >= 0 AND "bytesSent" >= 0 AND
    (outcome = 'started') = ("finishedAt" IS NULL))`);
}

export async function down() {
  throw new Error("Invoice report export migrations are forward-only.");
}
