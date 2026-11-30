import type { Knex } from "knex";

type Grant = { role: string; permission: string; scope: string };

export async function provisionInvoiceVoidPermissions(db: Knex) {
  const workspaces = await db("workspacePolicies").orderBy("workspaceId").pluck<string[]>("workspaceId");
  for (const workspaceId of workspaces) {
    await db("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    const policy = await db("workspacePolicies").where({ workspaceId }).forUpdate()
      .first<{ revision: number }>("revision");
    if (!policy) throw new Error("Workspace policy disappeared during invoice void upgrade.");
    const before = await db("workspaceRolePolicies").where({ workspaceId })
      .select<Grant[]>("role", "permission", "scope").orderBy(["role", "permission"]);
    const additions = (["owner", "admin"] as const).filter(role =>
      before.some(grant => grant.role === role && grant.permission === "invoices.read") &&
      !before.some(grant => grant.role === role && grant.permission === "invoices.void"))
      .map(role => ({ workspaceId, role, permission: "invoices.void", scope: "workspace" }));
    if (!additions.length) continue;
    await db("workspaceRolePolicies").insert(additions);
    const after = await db("workspaceRolePolicies").where({ workspaceId })
      .select<Grant[]>("role", "permission", "scope").orderBy(["role", "permission"]);
    await db("workspacePolicies").where({ workspaceId, revision: policy.revision })
      .update({ revision: policy.revision + 1, updatedAt: db.fn.now() });
    await db("authorizationAudit").insert({
      workspaceId, actorId: "system:migration", action: "migration.invoice-void-permission",
      beforeRevision: policy.revision, afterRevision: policy.revision + 1,
      beforePolicy: JSON.stringify({ workspaceId, revision: policy.revision, grants: before }),
      afterPolicy: JSON.stringify({ workspaceId, revision: policy.revision + 1, grants: after }),
    });
  }
}

export async function up(db: Knex) {
  await db.schema.createTable("invoiceVoids", table => {
    table.uuid("id").primary();
    table.uuid("workspaceId").notNullable();
    table.uuid("invoiceId").notNullable();
    table.text("reason").notNullable();
    table.text("actorId").references("id").inTable("users").onDelete("SET NULL");
    table.timestamp("createdAt", { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.unique(["workspaceId", "invoiceId"]);
    table.foreign(["workspaceId", "invoiceId"])
      .references(["workspaceId", "invoiceId"]).inTable("invoiceIssuances").onDelete("CASCADE");
    table.check('char_length(btrim("reason")) BETWEEN 1 AND 1000');
  });
  await db.raw("REVOKE ALL ON ?? FROM PUBLIC", ["invoiceVoids"]);
  const roles = await db("pg_roles")
    .whereIn("rolname", ["salesmora_runtime", "salesmora_web", "salesmora_worker", "salesmora_admin_app"])
    .pluck<string[]>("rolname");
  for (const role of roles) await db.raw("REVOKE ALL ON ?? FROM ??", ["invoiceVoids", role]);
  if (roles.includes("salesmora_web")) await db.raw("GRANT SELECT, INSERT ON ?? TO ??", ["invoiceVoids", "salesmora_web"]);
  if (roles.includes("salesmora_worker")) {
    await db.raw("GRANT SELECT (??, ??, ??) ON ?? TO ??",
      ["id", "workspaceId", "invoiceId", "invoiceVoids", "salesmora_worker"]);
  }
  await provisionInvoiceVoidPermissions(db);
}

export async function down() {
  throw new Error("Invoice void migrations are forward-only.");
}
