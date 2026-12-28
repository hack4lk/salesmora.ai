import type { Knex } from "knex";
import { estimateChangeOrderDeliveryWorkerGrants } from "../estimates/change-order-storage";

export async function up(db: Knex) {
  await db.raw("SET LOCAL lock_timeout = '5s'");
  await db.schema.alterTable("estimate_change_order_deliveries", table => {
    table.integer("attemptCount").notNullable().defaultTo(0);
    table.timestamp("nextAttemptAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp("sentAt", { useTz: true });
    table.text("providerMessageId");
  });
  await db.raw(`ALTER TABLE estimate_change_order_deliveries ADD CONSTRAINT change_order_delivery_attempt_count
    CHECK ("attemptCount" BETWEEN 0 AND 5)`);
  await db.raw(`CREATE INDEX change_order_delivery_due ON estimate_change_order_deliveries ("nextAttemptAt", "orderId")
    WHERE status = 'queued'`);
  if (await db("pg_roles").where({ rolname: "salesmora_worker" }).first("rolname")) {
    for (const [table, privileges] of Object.entries(estimateChangeOrderDeliveryWorkerGrants)) {
      await db.raw(`GRANT ${privileges} ON ?? TO salesmora_worker`, [table]);
    }
  }
}

export async function down() {
  throw new Error("Change order delivery migrations are forward-only.");
}
