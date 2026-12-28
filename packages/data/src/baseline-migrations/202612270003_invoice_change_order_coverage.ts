import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.createTable("invoice_change_order_coverage", table => {
    table.uuid("workspaceId").notNullable();
    table.uuid("invoiceId").notNullable();
    table.uuid("id").notNullable();
    table.integer("sequence").notNullable();
    table.integer("draftVersion").notNullable();
    table.string("acceptedSetVersion", 64).notNullable();
    table.string("requestHash", 64).notNullable();
    table.jsonb("selections").notNullable();
    table.text("actorId").references("id").inTable("users").onDelete("SET NULL");
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.primary(["workspaceId", "id"], "invoice_change_order_confirmation_id");
    table.unique(["workspaceId", "invoiceId", "id"], "invoice_change_order_confirmation_invoice");
    table.unique(["workspaceId", "invoiceId", "sequence"], "invoice_change_order_confirmation_sequence");
    table.foreign(["workspaceId", "invoiceId"], "invoice_change_order_invoice_fk")
      .references(["workspaceId", "id"]).inTable("invoices").onDelete("CASCADE");
    table.check(`sequence > 0 AND "draftVersion" > 0 AND "acceptedSetVersion" ~ '^[0-9a-f]{64}$'
      AND "requestHash" ~ '^[0-9a-f]{64}$' AND jsonb_typeof(selections) = 'object'`);
  });
  await db.schema.createTable("invoice_issued_change_order_coverage", table => {
    table.uuid("workspaceId").notNullable();
    table.uuid("invoiceId").notNullable();
    table.uuid("coverageId").notNullable();
    table.primary(["workspaceId", "invoiceId"], "invoice_issued_change_order_confirmation");
    table.foreign(["workspaceId", "invoiceId"], "invoice_change_order_issuance_fk")
      .references(["workspaceId", "invoiceId"]).inTable("invoiceIssuances").onDelete("CASCADE");
    table.foreign(["workspaceId", "invoiceId", "coverageId"], "invoice_issued_change_order_coverage_fk")
      .references(["workspaceId", "invoiceId", "id"]).inTable("invoice_change_order_coverage").onDelete("CASCADE");
  });
  const roles = await db("pg_roles").whereIn("rolname", ["salesmora_runtime", "salesmora_web", "salesmora_worker", "salesmora_admin_app"])
    .pluck<string[]>("rolname");
  for (const table of ["invoice_change_order_coverage", "invoice_issued_change_order_coverage"]) {
    await db.raw("REVOKE ALL ON ?? FROM PUBLIC", [table]);
    for (const role of roles) await db.raw("REVOKE ALL ON ?? FROM ??", [table, role]);
    if (roles.includes("salesmora_web")) await db.raw("GRANT SELECT, INSERT ON ?? TO salesmora_web", [table]);
  }
}

export async function down() {
  throw new Error("Invoice change order coverage migrations are forward-only.");
}
