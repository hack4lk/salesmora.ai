import type { Knex } from "knex";
import { invoiceChatReadEvidenceSchema, invoiceChatReferenceSchema, type AuthorizationContext } from "@salesmora/contracts";
import { resolveAuthorizedCollectionScope } from "@salesmora/domain";
import { AuthorizationAccessError } from "../authorization/store";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";
import { readInvoiceList } from "./list";

async function allowed(trx: Knex.Transaction, context: AuthorizationContext) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  return scope.allowed && scope.scope === "workspace" && await invoiceAssistantWorkspaceAllowed(trx, context);
}

export async function readInvoiceForAssistant(trx: Knex.Transaction, context: AuthorizationContext, rawRef: unknown) {
  const ref = invoiceChatReferenceSchema.parse(rawRef);
  if (!await allowed(trx, context)) throw new AuthorizationAccessError();
  const id = ref.toUpperCase().startsWith("INV-")
    ? (await trx("invoiceIssuances").where({ workspaceId: context.workspaceId, number: Number(ref.slice(4)) })
      .first<{ invoiceId: string }>("invoiceId"))?.invoiceId
    : ref.toLowerCase();
  if (!id) return null;
  const result = await readInvoiceList(trx, context, context.enabledPermissions, {
    workspaceId: context.workspaceId, view: "all", search: "", parent: "all", page: 1, pageSize: 25,
  }, id);
  const row = result.rows[0];
  if (!row) return null;
  return { id: row.id, number: row.number, name: row.name, status: row.status,
    delivery: row.delivery, dueDate: row.dueDate, totalCents: row.totalCents };
}

export async function invoiceChatReadEvidenceAllowed(trx: Knex.Transaction, context: AuthorizationContext, raw: unknown) {
  const parsed = invoiceChatReadEvidenceSchema.safeParse(raw);
  if (!parsed.success || !await allowed(trx, context)) return false;
  if (!parsed.data.ids.length) return true;
  const rows = await trx("invoices").where({ workspaceId: context.workspaceId })
    .whereIn("id", parsed.data.ids).pluck<string[]>("id");
  return rows.length === parsed.data.ids.length;
}
