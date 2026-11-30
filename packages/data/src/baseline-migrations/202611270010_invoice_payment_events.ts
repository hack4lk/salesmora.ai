import type { Knex } from "knex";

type Grant = { role: string; permission: string; scope: string };

export async function provisionInvoicePaymentPermissions(db: Knex) {
  const workspaces = await db("workspacePolicies").orderBy("workspaceId").pluck<string[]>("workspaceId");
  for (const workspaceId of workspaces) {
    await db("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    const policy = await db("workspacePolicies").where({ workspaceId }).forUpdate()
      .first<{ revision: number }>("revision");
    if (!policy) throw new Error("Workspace policy disappeared during invoice payment upgrade.");
    const before = await db("workspaceRolePolicies").where({ workspaceId })
      .select<Grant[]>("role", "permission", "scope").orderBy(["role", "permission"]);
    const additions = (["owner", "admin"] as const).filter(role =>
      before.some(grant => grant.role === role && grant.permission === "invoices.read") &&
      !before.some(grant => grant.role === role && grant.permission === "invoices.paymentRecord"))
      .map(role => ({ workspaceId, role, permission: "invoices.paymentRecord", scope: "workspace" }));
    if (!additions.length) continue;

    await db("workspaceRolePolicies").insert(additions);
    const after = await db("workspaceRolePolicies").where({ workspaceId })
      .select<Grant[]>("role", "permission", "scope").orderBy(["role", "permission"]);
    await db("workspacePolicies").where({ workspaceId, revision: policy.revision })
      .update({ revision: policy.revision + 1, updatedAt: db.fn.now() });
    await db("authorizationAudit").insert({
      workspaceId,
      actorId: "system:migration",
      action: "migration.invoice-payment-permission",
      beforeRevision: policy.revision,
      afterRevision: policy.revision + 1,
      beforePolicy: JSON.stringify({ workspaceId, revision: policy.revision, grants: before }),
      afterPolicy: JSON.stringify({ workspaceId, revision: policy.revision + 1, grants: after }),
    });
  }
}

export async function up(db: Knex) {
  await db.schema.createTable("invoicePaymentEvents", table => {
    table.uuid("id").primary();
    table.uuid("workspaceId").notNullable();
    table.uuid("invoiceId").notNullable();
    table.string("action", 16).notNullable();
    table.bigInteger("amountCents").notNullable();
    table.date("paymentDate");
    table.uuid("reversesEventId");
    table.text("reason");
    table.text("actorId").references("id").inTable("users").onDelete("SET NULL");
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.unique(["workspaceId", "invoiceId", "id"]);
    table.foreign(["workspaceId", "invoiceId"])
      .references(["workspaceId", "invoiceId"]).inTable("invoiceIssuances").onDelete("CASCADE");
    table.foreign(["workspaceId", "invoiceId", "reversesEventId"])
      .references(["workspaceId", "invoiceId", "id"]).inTable("invoicePaymentEvents").onDelete("CASCADE");
    table.index(["workspaceId", "invoiceId", "createdAt", "id"]);
    table.check(`"amountCents" BETWEEN 1 AND 100000000000`);
    table.check(`("action" = 'recorded' AND "paymentDate" IS NOT NULL
        AND "reversesEventId" IS NULL AND "reason" IS NULL)
      OR ("action" = 'reversed' AND "paymentDate" IS NULL
        AND "reversesEventId" IS NOT NULL
        AND "reason" IS NOT NULL
        AND char_length(btrim("reason")) BETWEEN 1 AND 1000)`);
  });
  await db.raw(`CREATE UNIQUE INDEX invoice_payment_events_one_reversal_per_event
    ON "invoicePaymentEvents" ("workspaceId", "invoiceId", "reversesEventId")
    WHERE "action" = 'reversed'`);
  await db.raw('REVOKE ALL ON ?? FROM PUBLIC', ["invoicePaymentEvents"]);

  const roles = await db("pg_roles")
    .whereIn("rolname", [
      "salesmora_runtime",
      "salesmora_web",
      "salesmora_worker",
      "salesmora_admin_app",
    ])
    .pluck<string[]>("rolname");
  for (const role of roles) {
    await db.raw("REVOKE ALL ON ?? FROM ??", ["invoicePaymentEvents", role]);
  }
  if (roles.includes("salesmora_web")) {
    await db.raw("GRANT SELECT, INSERT ON ?? TO ??", ["invoicePaymentEvents", "salesmora_web"]);
  }
  await provisionInvoicePaymentPermissions(db);
}

export async function down() {
  throw new Error("Invoice payment-event migrations are forward-only.");
}
