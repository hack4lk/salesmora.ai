import type { Knex } from "knex";
import { invoiceChatReadEvidenceSchema, type AuthorizationContext } from "@salesmora/contracts";
import { AuthorizationAccessError } from "../authorization/store";
import { admittedChatTurn, stageAdmittedChatTurn } from "../chat-request";
import { InvoiceDraftConflictError } from "./drafts";

export async function invoiceChatProposalTurn(trx: Knex.Transaction, context: AuthorizationContext, turnId: string, completed: boolean) {
  const identity = { workspaceId: context.workspaceId, userId: context.userId };
  const turn = admittedChatTurn(identity, turnId) ?? await trx("chatTurns").where({ ...identity, id: turnId })
    .first("id", "threadId", "state", "leaseUntil", "surfaceKey", "pageContext");
  if (!turn || !["home", "reports", "invoices.list", "invoice.detail"].includes(turn.surfaceKey))
    throw new AuthorizationAccessError();
  if (completed ? turn.state !== "completed" :
    !["accepted", "running"].includes(turn.state) || new Date(turn.leaseUntil).getTime() <= Date.now()) {
    throw new InvoiceDraftConflictError();
  }
  return turn;
}

export async function rememberInvoiceProposalEvidence(trx: Knex.Transaction, context: AuthorizationContext, turnId: string, invoiceId: string) {
  const identity = { workspaceId: context.workspaceId, userId: context.userId };
  if (stageAdmittedChatTurn(identity, turnId, { invoiceReadEvidence: { ids: [invoiceId] } })) return;
  const row = await trx("chatTurns").where({ ...identity, id: turnId }).whereIn("state", ["accepted", "running"])
    .forUpdate().first<{ invoiceReadEvidence: unknown }>("invoiceReadEvidence");
  if (!row) throw new InvoiceDraftConflictError();
  const previous = row.invoiceReadEvidence == null ? { ids: [] } : invoiceChatReadEvidenceSchema.parse(row.invoiceReadEvidence);
  const combined = invoiceChatReadEvidenceSchema.parse({ ids: [...new Set([...previous.ids, invoiceId])] });
  const count = await trx("chatTurns").where({ ...identity, id: turnId }).whereIn("state", ["accepted", "running"])
    .update({ invoiceReadEvidence: JSON.stringify(combined) });
  if (count !== 1) throw new InvoiceDraftConflictError();
}
