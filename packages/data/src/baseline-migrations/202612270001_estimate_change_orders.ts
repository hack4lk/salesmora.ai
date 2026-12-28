import type { Knex } from "knex";
import { estimateChangeOrderGrants } from "../estimates/change-order-storage";

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.createTable("estimate_change_orders", table => {
    table.uuid("id").primary();
    table.uuid("workspaceId").notNullable();
    table.uuid("estimateId").notNullable();
    table.uuid("estimateSnapshotId").notNullable();
    table.uuid("customerId");
    table.integer("sequence").notNullable();
    table.integer("version").notNullable();
    table.text("status").notNullable();
    table.jsonb("draft").notNullable();
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp("updatedAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.foreign(["workspaceId", "estimateId", "estimateSnapshotId"], "change_order_source_fk")
      .references(["workspaceId", "estimateId", "id"]).inTable("estimate_snapshots").onDelete("CASCADE");
    table.unique(["workspaceId", "estimateId", "sequence"], "change_order_estimate_sequence");
    table.unique(["workspaceId", "estimateId", "id"], "change_order_estimate_id");
    table.unique(["workspaceId", "id"], "change_order_workspace_id");
    table.check('sequence > 0 AND version > 0 AND jsonb_typeof(draft) = \'object\'');
    table.check("status IN ('draft','sent','published','accepted','declined','expired','withdrawn')");
  });
  await db.raw(`ALTER TABLE estimate_change_orders ADD CONSTRAINT change_order_customer_fk
    FOREIGN KEY ("workspaceId", "customerId") REFERENCES customers ("workspaceId", id)
    ON DELETE SET NULL ("customerId")`);
  await db.raw(`CREATE UNIQUE INDEX change_order_one_open ON estimate_change_orders ("workspaceId", "estimateId")
    WHERE status IN ('draft','sent','published')`);

  await db.schema.createTable("estimate_change_order_line_ids", table => {
    table.uuid("id").notNullable();
    table.uuid("workspaceId").notNullable();
    table.uuid("estimateId").notNullable();
    table.uuid("orderId").notNullable();
    table.primary(["workspaceId", "estimateId", "id"], "change_order_line_id");
    table.foreign(["workspaceId", "estimateId", "orderId"], "change_order_line_order_fk")
      .references(["workspaceId", "estimateId", "id"]).inTable("estimate_change_orders").onDelete("CASCADE");
  });

  await db.schema.createTable("estimate_change_order_snapshots", table => {
    table.uuid("workspaceId").notNullable();
    table.uuid("orderId").notNullable();
    table.integer("orderVersion").notNullable();
    table.jsonb("content").notNullable();
    table.string("contentHash", 64).notNullable();
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.primary(["workspaceId", "orderId"], "change_order_snapshot_pk");
    table.foreign(["workspaceId", "orderId"], "change_order_snapshot_order_fk")
      .references(["workspaceId", "id"]).inTable("estimate_change_orders").onDelete("CASCADE");
    table.check(`"orderVersion" > 0 AND "contentHash" ~ '^[0-9a-f]{64}$' AND jsonb_typeof(content) = 'object'`);
  });

  await db.schema.createTable("estimate_change_order_links", table => {
    table.uuid("workspaceId").notNullable();
    table.uuid("orderId").notNullable();
    table.string("tokenHash", 64).notNullable().unique();
    table.text("encryptedToken").notNullable();
    table.timestamp("expiresAt", { useTz: true });
    table.primary(["workspaceId", "orderId"], "change_order_link_pk");
    table.foreign(["workspaceId", "orderId"], "change_order_link_snapshot_fk")
      .references(["workspaceId", "orderId"]).inTable("estimate_change_order_snapshots").onDelete("CASCADE");
    table.check(`"tokenHash" ~ '^[0-9a-f]{64}$'`);
  });

  await db.schema.createTable("estimate_change_order_deliveries", table => {
    table.uuid("workspaceId").notNullable();
    table.uuid("orderId").notNullable();
    table.text("recipient").notNullable();
    table.text("subject").notNullable();
    table.text("requestedBy").references("id").inTable("users").onDelete("SET NULL");
    table.text("status").notNullable().defaultTo("queued");
    table.timestamp("queuedAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.primary(["workspaceId", "orderId"], "change_order_delivery_pk");
    table.foreign(["workspaceId", "orderId"], "change_order_delivery_snapshot_fk")
      .references(["workspaceId", "orderId"]).inTable("estimate_change_order_snapshots").onDelete("CASCADE");
    table.check("status IN ('queued','sent','failed','cancelled') AND char_length(recipient) BETWEEN 1 AND 254 AND char_length(subject) BETWEEN 1 AND 300");
  });

  await db.schema.createTable("estimate_change_order_activity", table => {
    table.uuid("id").primary();
    table.uuid("workspaceId").notNullable();
    table.uuid("orderId").notNullable();
    table.text("actorId").references("id").inTable("users").onDelete("SET NULL");
    table.text("type").notNullable();
    table.integer("orderVersion").notNullable();
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.foreign(["workspaceId", "orderId"], "change_order_activity_order_fk")
      .references(["workspaceId", "id"]).inTable("estimate_change_orders").onDelete("CASCADE");
    table.unique(["workspaceId", "orderId", "orderVersion"], "change_order_activity_version");
    table.check(`type IN ('created','updated','sent','published','expired') AND "orderVersion" > 0`);
  });

  await db.schema.createTable("estimate_change_order_receipts", table => {
    table.uuid("workspaceId").notNullable();
    table.uuid("orderId").notNullable();
    table.uuid("submissionId").notNullable();
    table.text("actorId").references("id").inTable("users").onDelete("SET NULL");
    table.string("requestHash", 64).notNullable();
    table.text("operation").notNullable();
    table.integer("orderVersion").notNullable();
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.primary(["workspaceId", "submissionId"], "change_order_receipt_pk");
    table.foreign(["workspaceId", "orderId"], "change_order_receipt_order_fk")
      .references(["workspaceId", "id"]).inTable("estimate_change_orders").onDelete("CASCADE");
    table.check(`operation IN ('create','update','send','publish') AND "requestHash" ~ '^[0-9a-f]{64}$' AND "orderVersion" > 0`);
  });

  const roles = await db("pg_roles").whereIn("rolname", ["salesmora_runtime", "salesmora_web", "salesmora_worker", "salesmora_admin_app"])
    .pluck<string[]>("rolname");
  for (const [table, privileges] of Object.entries(estimateChangeOrderGrants)) {
    await db.raw("REVOKE ALL ON ?? FROM PUBLIC", [table]);
    for (const role of roles) await db.raw("REVOKE ALL ON ?? FROM ??", [table, role]);
    if (roles.includes("salesmora_web")) await db.raw(`GRANT ${privileges.web} ON ?? TO salesmora_web`, [table]);
  }
}

export async function down() {
  throw new Error("Estimate change order migrations are forward-only.");
}
