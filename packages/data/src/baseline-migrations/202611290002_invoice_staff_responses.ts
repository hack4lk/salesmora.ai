import type { Knex } from "knex";

type Grant = { role: string; permission: string; scope: string };

export async function provisionInvoiceDecisionPermissions(db: Knex) {
  const workspaces = await db("workspacePolicies").orderBy("workspaceId").pluck<string[]>("workspaceId");
  for (const workspaceId of workspaces) {
    await db("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    const policy = await db("workspacePolicies").where({ workspaceId }).forUpdate()
      .first<{ revision: number }>("revision");
    if (!policy) throw new Error("Workspace policy disappeared during invoice response upgrade.");
    const before = await db("workspaceRolePolicies").where({ workspaceId })
      .select<Grant[]>("role", "permission", "scope").orderBy(["role", "permission"]);
    const additions = (["owner", "admin"] as const).filter(role =>
      before.some(grant => grant.role === role && grant.permission === "invoices.read") &&
      !before.some(grant => grant.role === role && grant.permission === "invoices.decide"))
      .map(role => ({ workspaceId, role, permission: "invoices.decide", scope: "workspace" }));
    if (!additions.length) continue;
    await db("workspaceRolePolicies").insert(additions);
    const after = await db("workspaceRolePolicies").where({ workspaceId })
      .select<Grant[]>("role", "permission", "scope").orderBy(["role", "permission"]);
    await db("workspacePolicies").where({ workspaceId, revision: policy.revision })
      .update({ revision: policy.revision + 1, updatedAt: db.fn.now() });
    await db("authorizationAudit").insert({
      workspaceId, actorId: "system:migration", action: "migration.invoice-response-permission",
      beforeRevision: policy.revision, afterRevision: policy.revision + 1,
      beforePolicy: JSON.stringify({ workspaceId, revision: policy.revision, grants: before }),
      afterPolicy: JSON.stringify({ workspaceId, revision: policy.revision + 1, grants: after }),
    });
  }
}

export async function up(db: Knex) {
  await db.schema.alterTable("invoiceCustomerResponses", table => {
    table.uuid("linkId").nullable().alter();
    table.string("source", 8).notNullable().defaultTo("customer");
    table.text("actorId").references("id").inTable("users").onDelete("SET NULL");
    table.string("actorName", 200);
    table.check(`("source" = 'customer' AND "linkId" IS NOT NULL AND "actorId" IS NULL AND "actorName" IS NULL)
      OR ("source" = 'staff' AND "linkId" IS NULL AND "actorName" IS NOT NULL AND char_length(btrim("actorName")) > 0)`,
    [], "invoice_customer_response_provenance");
    table.foreign(["workspaceId", "invoiceId"])
      .references(["workspaceId", "invoiceId"]).inTable("invoiceIssuances").onDelete("CASCADE");
  });
  await provisionInvoiceDecisionPermissions(db);
}

export async function down() {
  throw new Error("Invoice staff-response migrations are forward-only.");
}
