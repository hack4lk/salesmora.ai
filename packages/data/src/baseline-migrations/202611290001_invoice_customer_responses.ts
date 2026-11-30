import type { Knex } from "knex";

export async function up(db: Knex) {
  await db.schema.alterTable("invoicePublicLinks", table => {
    table.unique(["workspaceId", "invoiceId", "id"]);
  });
  await db.schema.createTable("invoiceCustomerResponses", table => {
    table.uuid("id").primary();
    table.uuid("workspaceId").notNullable();
    table.uuid("invoiceId").notNullable();
    table.uuid("linkId").notNullable();
    table.string("snapshotHash", 64).notNullable();
    table.string("decision", 8).notNullable();
    table.text("reason").notNullable();
    table.timestamp("respondedAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.unique(["workspaceId", "invoiceId"]);
    table.foreign(["workspaceId", "invoiceId", "linkId"])
      .references(["workspaceId", "invoiceId", "id"]).inTable("invoicePublicLinks").onDelete("CASCADE");
    table.check(`"snapshotHash" ~ '^[0-9a-f]{64}$' AND
      "decision" IN ('accepted', 'declined') AND char_length("reason") <= 2000 AND
      "reason" = btrim("reason") AND ("decision" = 'declined' OR "reason" = '')`);
  });
  await db.raw("REVOKE ALL ON ?? FROM PUBLIC", ["invoiceCustomerResponses"]);
  const roles = await db("pg_roles").whereIn("rolname", [
    "salesmora_runtime", "salesmora_web", "salesmora_worker", "salesmora_admin_app",
  ]).pluck<string[]>("rolname");
  for (const role of roles) {
    await db.raw("REVOKE ALL ON ?? FROM ??", ["invoiceCustomerResponses", role]);
  }
  if (roles.includes("salesmora_web")) {
    await db.raw("GRANT SELECT, INSERT ON ?? TO ??", ["invoiceCustomerResponses", "salesmora_web"]);
  }
}

export async function down() {
  throw new Error("Invoice customer-response migrations are forward-only.");
}
