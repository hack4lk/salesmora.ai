import type { Knex } from "knex";
import { estimateChangeOrderDecisionGrants } from "../estimates/change-order-storage";

async function extendCheck(db: Knex, table: string, previousValue: string, name: string, condition: string) {
  const existing = await db("pg_constraint").whereRaw("conrelid = to_regclass(?) AND contype = 'c'", [table])
    .whereRaw("position(? in pg_get_constraintdef(oid)) > 0", [previousValue]).first<{ conname: string }>("conname");
  if (!existing) throw new Error(`Missing change order check on ${table}.`);
  await db.raw(`ALTER TABLE ?? DROP CONSTRAINT ??, ADD CONSTRAINT ?? CHECK (${condition})`, [table, existing.conname, name]);
}

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.createTable("estimate_change_order_decisions", table => {
    table.uuid("id").primary();
    table.uuid("workspaceId").notNullable();
    table.uuid("orderId").notNullable();
    table.integer("orderVersion").notNullable();
    table.uuid("previousDecisionId");
    table.text("outcome").notNullable();
    table.date("decisionDate").notNullable();
    table.text("channel").notNullable();
    table.text("note").notNullable();
    table.text("reason");
    table.text("actorId").references("id").inTable("users").onDelete("SET NULL");
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.foreign(["workspaceId", "orderId"], "change_order_decision_snapshot_fk")
      .references(["workspaceId", "orderId"]).inTable("estimate_change_order_snapshots").onDelete("CASCADE");
    table.unique(["workspaceId", "orderId", "orderVersion"], "change_order_decision_version");
    table.unique(["workspaceId", "orderId", "id", "outcome"], "change_order_decision_identity");
    table.foreign(["workspaceId", "orderId", "previousDecisionId", "outcome"], "change_order_previous_decision_fk")
      .references(["workspaceId", "orderId", "id", "outcome"]).inTable("estimate_change_order_decisions");
    table.check(`"orderVersion" > 0 AND outcome IN ('accepted','declined')
      AND channel IN ('email','phone','in-person','other') AND char_length(note) <= 500
      AND (("previousDecisionId" IS NULL AND reason IS NULL) OR
        ("previousDecisionId" IS NOT NULL AND "previousDecisionId" <> id AND reason IS NOT NULL
          AND char_length(btrim(reason)) BETWEEN 1 AND 500))`);
  });
  await db.raw(`CREATE UNIQUE INDEX change_order_initial_decision ON estimate_change_order_decisions ("workspaceId", "orderId")
    WHERE "previousDecisionId" IS NULL`);
  await db.raw(`CREATE UNIQUE INDEX change_order_decision_successor ON estimate_change_order_decisions ("previousDecisionId")
    WHERE "previousDecisionId" IS NOT NULL`);

  await extendCheck(db, "estimate_change_order_receipts", "'publish'", "change_order_receipt_fields",
    `operation IN ('create','update','send','publish','record-decision','correct-decision')
      AND "requestHash" ~ '^[0-9a-f]{64}$' AND "orderVersion" > 0`);
  await extendCheck(db, "estimate_change_order_activity", "'published'", "change_order_activity_fields",
    `type IN ('created','updated','sent','published','expired','decision-recorded','decision-corrected') AND "orderVersion" > 0`);

  const table = "estimate_change_order_decisions";
  const roles = await db("pg_roles").whereIn("rolname", ["salesmora_runtime", "salesmora_web", "salesmora_worker", "salesmora_admin_app"])
    .pluck<string[]>("rolname");
  await db.raw("REVOKE ALL ON ?? FROM PUBLIC", [table]);
  for (const role of roles) await db.raw("REVOKE ALL ON ?? FROM ??", [table, role]);
  if (roles.includes("salesmora_web")) {
    await db.raw(`GRANT ${estimateChangeOrderDecisionGrants.web} ON ?? TO salesmora_web`, [table]);
  }
}

export async function down() {
  throw new Error("Estimate change order decision migrations are forward-only.");
}
