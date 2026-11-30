import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  chatPageContextSchema, invoiceIssueChatBindingSchema, invoiceIssueChatDecisionSchema,
  invoiceIssueChatProposeSchema, invoiceIssueChatStoredSchema, invoiceIssueChatViewSchema,
  type AuthorizationContext, type InvoiceIssueChatStored, type InvoiceIssueChatTicket, type PermissionId,
} from "@salesmora/contracts";
import { authorize } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { estimateProposalAuthority, estimateProposalDigest } from "../estimates/chat-proposals";
import { proposalStorage } from "../proposal-storage";
import { supersedeProposals } from "../chat-proposals";
import { readInvoiceForAssistant } from "./assistant-read";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";
import { invoiceChatProposalTurn, rememberInvoiceProposalEvidence } from "./chat-common";
import { InvoiceDraftConflictError, InvoiceDraftValidationError } from "./drafts";
import { issueInvoice, readInvoiceIssuanceReview, readIssuedInvoice } from "./issuance";

const storage = proposalStorage("invoiceIssue", invoiceIssueChatStoredSchema);
const digest = estimateProposalDigest;
const identityFor = (context: AuthorizationContext) => ({ workspaceId: context.workspaceId, userId: context.userId });
const conflict = () => new InvoiceDraftConflictError();
type Row = WorkspaceIdentity & {
  id: string; threadId: string; turnId: string;
  state: "pending" | "confirmed" | "cancelled" | "superseded";
  payload: InvoiceIssueChatStored;
};

function binding(ticket: InvoiceIssueChatTicket) {
  return invoiceIssueChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, invoiceId: ticket.invoiceId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, reviewHash: ticket.reviewHash,
  });
}
function inputHash(payload: InvoiceIssueChatStored) {
  const ticket = Object.fromEntries(Object.entries(payload.ticket).filter(([key]) => key !== "state" && key !== "inputHash"));
  return digest({ ticket, review: payload.review });
}
async function visible(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = invoiceIssueChatStoredSchema.parse(row.payload);
  if (payload.ticket.id !== row.id || payload.ticket.inputHash !== inputHash(payload) ||
      payload.ticket.state !== row.state && !(row.state === "superseded" && payload.ticket.state === "pending") ||
      !await invoiceAssistantWorkspaceAllowed(trx, context) ||
      payload.ticket.authorizationVersion !== await estimateProposalAuthority(trx, context) ||
      !authorize(context, { permission: "invoices.issue", resource: {
        kind: "invoice", id: payload.ticket.invoiceId, workspaceId: context.workspaceId,
      } }).allowed) throw new AuthorizationAccessError();
  if ((await invoiceChatProposalTurn(trx, context, row.turnId, true)).threadId !== row.threadId) throw new AuthorizationAccessError();
  const query = { workspaceId: context.workspaceId, invoiceId: payload.ticket.invoiceId };
  if (row.state === "confirmed") {
    const issued = await readIssuedInvoice(trx, identityFor(context), context.enabledPermissions, query);
    const saved = await trx("invoiceIssuances").where({ ...query, actorId: context.userId, submissionId: row.id })
      .first("snapshotHash", "reviewHash");
    if (!saved || !payload.receipt || saved.snapshotHash !== payload.receipt.snapshotHash ||
        saved.reviewHash !== payload.ticket.reviewHash || issued.snapshotHash !== payload.receipt.snapshotHash ||
        issued.paper.content.number !== payload.receipt.number || issued.issuedAt !== payload.receipt.issuedAt) throw conflict();
    return invoiceIssueChatViewSchema.parse(payload);
  }
  if (await trx("invoiceIssuances").where(query).first("invoiceId")) throw conflict();
  const review = await readInvoiceIssuanceReview(trx, identityFor(context), context.enabledPermissions, query);
  if (digest(review) !== digest(payload.review) || payload.receipt) throw conflict();
  return invoiceIssueChatViewSchema.parse({ ...payload, ticket: { ...payload.ticket,
    state: row.state === "pending" && Date.parse(payload.ticket.expiresAt) <= Date.now() ? "expired" : row.state } });
}

export async function proposeInvoiceChatIssue(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], turnId: string, raw: unknown, signal: AbortSignal,
) {
  const { request } = invoiceIssueChatProposeSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, true, async (trx, context) => {
    signal.throwIfAborted();
    const authorizationVersion = await estimateProposalAuthority(trx, context);
    const turn = await invoiceChatProposalTurn(trx, context, turnId, false);
    const page = chatPageContextSchema.parse(turn.pageContext);
    const selected = turn.surfaceKey === "invoice.detail" ? page.recordRefs?.find(ref => ref.type === "invoice")?.id : undefined;
    const ref = request.invoiceRef ?? selected;
    const message = (await trx("chatMessages").where({ turnId, role: "user" }).first<{ text: string }>("text"))?.text ?? "";
    if (!ref || ref.toLowerCase() !== selected?.toLowerCase() &&
        !message.toLowerCase().split(/[^a-z0-9-]+/).includes(ref.toLowerCase()))
      throw new InvoiceDraftValidationError("Provide the exact invoice number or ID.");
    const invoice = await readInvoiceForAssistant(trx, context, ref);
    if (!invoice) throw new AuthorizationAccessError();
    if (invoice.status !== "draft") throw new InvoiceDraftValidationError("Only a saved Draft invoice can be issued.");
    const review = await readInvoiceIssuanceReview(trx, identity, enabled, { workspaceId: identity.workspaceId, invoiceId: invoice.id });
    if (!review.canIssue) throw new AuthorizationAccessError();
    if (!review.paper || !review.reviewHash) throw new InvoiceDraftValidationError(review.issues.join(" ") || "Complete the invoice before issuing.");
    const now = new Date();
    const payload = invoiceIssueChatStoredSchema.parse({
      ticket: { id: randomUUID(), inputHash: "0".repeat(64), authorizationVersion, createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 900000).toISOString(), state: "pending",
        invoiceId: invoice.id, reviewHash: review.reviewHash, actionType: "invoice.issue" },
      review, receipt: null,
    });
    payload.ticket.inputHash = inputHash(payload);
    await supersedeProposals(trx, context, turn.threadId, "invoiceIssue", now.toISOString());
    await storage.insert(trx, context, turn, payload);
    await rememberInvoiceProposalEvidence(trx, context, turn.id, invoice.id);
    signal.throwIfAborted();
    return payload.ticket;
  });
}

export async function visibleInvoiceChatIssue(trx: Knex.Transaction, context: AuthorizationContext, turnId: string) {
  const row = await storage.read(trx, context, { turnId });
  if (!row) return undefined;
  try { return await visible(trx, context, row); }
  catch (error) {
    if (error instanceof AuthorizationAccessError || error instanceof InvoiceDraftConflictError ||
        error instanceof InvoiceDraftValidationError) return undefined;
    throw error;
  }
}
export async function readInvoiceChatIssue(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const request = invoiceIssueChatBindingSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const row = await storage.read(trx, context, { id: request.id });
    if (!row) throw new AuthorizationAccessError();
    if (digest(request) !== digest(binding(row.payload.ticket))) throw conflict();
    return visible(trx, context, row);
  });
}
export async function operateInvoiceChatIssue(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = invoiceIssueChatDecisionSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const row = await storage.read(trx, context, { id: input.request.id }, true);
    if (!row) throw new AuthorizationAccessError();
    if (digest(input.request) !== digest(binding(row.payload.ticket))) throw conflict();
    if (row.state === "confirmed" || row.state === "cancelled") {
      if (input.decision !== (row.state === "confirmed" ? "confirm" : "cancel")) throw conflict();
      return { view: await visible(trx, context, row) };
    }
    if (row.state !== "pending" || (await visible(trx, context, row)).ticket.state !== "pending") throw conflict();
    const payload = invoiceIssueChatStoredSchema.parse(row.payload);
    if (input.decision === "confirm") payload.receipt = await issueInvoice(trx, identity, enabled, {
      workspaceId: identity.workspaceId, invoiceId: payload.ticket.invoiceId, expectedVersion: payload.review.version,
      reviewHash: payload.ticket.reviewHash, submissionId: payload.ticket.id,
    });
    const state = input.decision === "confirm" ? "confirmed" : "cancelled";
    payload.ticket.state = state;
    await storage.save(trx, context, row, payload, state);
    return { view: await visible(trx, context, { ...row, state, payload }) };
  });
}
