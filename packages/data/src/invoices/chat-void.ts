import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  chatPageContextSchema, invoiceVoidChatBindingSchema,
  invoiceVoidChatDecisionSchema, invoiceVoidChatProposeSchema, invoiceVoidChatStoredSchema,
  invoiceVoidChatViewSchema, type AuthorizationContext, type InvoiceVoidChatStored,
  type InvoiceVoidChatTicket, type PermissionId,
} from "@salesmora/contracts";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { estimateProposalAuthority, estimateProposalDigest } from "../estimates/chat-proposals";
import { proposalStorage } from "../proposal-storage";
import { supersedeProposals } from "../chat-proposals";
import { readInvoiceForAssistant } from "./assistant-read";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";
import { InvoiceDraftConflictError, InvoiceDraftValidationError } from "./drafts";
import { readInvoiceVoid, voidInvoice } from "./void";
import { invoiceChatProposalTurn as activeTurn, rememberInvoiceProposalEvidence as rememberInvoice } from "./chat-common";

const storage = proposalStorage("invoiceVoid", invoiceVoidChatStoredSchema);
const digest = estimateProposalDigest;
const identityFor = (context: AuthorizationContext) => ({ workspaceId: context.workspaceId, userId: context.userId });
const conflict = () => new InvoiceDraftConflictError();
type Row = WorkspaceIdentity & {
  id: string; threadId: string; turnId: string;
  state: "pending" | "confirmed" | "cancelled" | "superseded";
  payload: InvoiceVoidChatStored;
};

export function invoiceVoidChatBinding(ticket: InvoiceVoidChatTicket) {
  return invoiceVoidChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, invoiceId: ticket.invoiceId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}
function inputHash(payload: InvoiceVoidChatStored) {
  const ticket = Object.fromEntries(Object.entries(payload.ticket).filter(([key]) => key !== "state" && key !== "inputHash"));
  return digest({ ticket, invoice: payload.invoice, reason: payload.reason });
}
async function checked(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = invoiceVoidChatStoredSchema.parse(row.payload);
  if (payload.ticket.id !== row.id || payload.ticket.inputHash !== inputHash(payload) ||
      payload.ticket.state !== row.state && !(row.state === "superseded" && payload.ticket.state === "pending") ||
      !await invoiceAssistantWorkspaceAllowed(trx, context) ||
      payload.ticket.authorizationVersion !== await estimateProposalAuthority(trx, context)) throw new AuthorizationAccessError();
  if ((await activeTurn(trx, context, row.turnId, true)).threadId !== row.threadId) throw new AuthorizationAccessError();
  return payload;
}
async function visible(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = await checked(trx, context, row);
  const current = await readInvoiceVoid(trx, identityFor(context), context.enabledPermissions, {
    workspaceId: context.workspaceId, invoiceId: payload.ticket.invoiceId,
  });
  if (!current.canVoid || current.snapshotHash !== payload.invoice.snapshotHash) throw conflict();
  if (row.state === "confirmed") {
    const saved = await trx("invoiceVoids").where({ workspaceId: context.workspaceId, invoiceId: current.invoiceId,
      actorId: context.userId, reason: payload.reason }).first("id");
    if (!saved || current.status !== "void" || !payload.receipt ||
        digest({ ...current, status: payload.invoice.status }) !== digest(payload.invoice)) throw conflict();
    return invoiceVoidChatViewSchema.parse({ ...payload, invoice: current });
  }
  if (digest(current) !== digest(payload.invoice) || payload.receipt) throw conflict();
  return invoiceVoidChatViewSchema.parse({ ...payload, ticket: { ...payload.ticket,
    state: row.state === "pending" && Date.parse(payload.ticket.expiresAt) <= Date.now() ? "expired" : row.state } });
}

export async function proposeInvoiceChatVoid(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], turnId: string, raw: unknown, signal: AbortSignal,
) {
  const { request } = invoiceVoidChatProposeSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, true, async (trx, context) => {
    signal.throwIfAborted();
    const authorizationVersion = await estimateProposalAuthority(trx, context);
    const turn = await activeTurn(trx, context, turnId, false);
    const page = chatPageContextSchema.parse(turn.pageContext);
    const selected = turn.surfaceKey === "invoice.detail" ? page.recordRefs?.find(ref => ref.type === "invoice")?.id : undefined;
    const ref = request.invoiceRef ?? selected;
    const message = await trx("chatMessages").where({ turnId, role: "user" }).first<{ text: string }>("text");
    if (!ref || ref.toLowerCase() !== selected?.toLowerCase() &&
        !message?.text.toLowerCase().split(/[^a-z0-9-]+/).includes(ref.toLowerCase()))
      throw new InvoiceDraftValidationError("Provide the exact invoice number or ID.");
    if (request.reason !== null && !message?.text.includes(request.reason))
      throw new InvoiceDraftValidationError("Quote a reason supplied in your current message.");
    const invoice = await readInvoiceForAssistant(trx, context, ref);
    if (!invoice) throw new AuthorizationAccessError();
    const review = await readInvoiceVoid(trx, identity, enabled, { workspaceId: identity.workspaceId, invoiceId: invoice.id });
    if (!review.canVoid) throw new AuthorizationAccessError();
    if (!["unpaid", "overdue", "noPaymentRequired"].includes(review.status))
      throw new InvoiceDraftValidationError("Only an unpaid issued invoice can be voided.");
    const now = new Date();
    const payload = invoiceVoidChatStoredSchema.parse({
      ticket: { id: randomUUID(), inputHash: "0".repeat(64), authorizationVersion, createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 900000).toISOString(), state: "pending",
        invoiceId: invoice.id, snapshotHash: review.snapshotHash, actionType: "invoice.void" },
      invoice: review, reason: request.reason?.trim() ?? "", receipt: null,
    });
    payload.ticket.inputHash = inputHash(payload);
    await supersedeProposals(trx, context, turn.threadId, "invoiceVoid", now.toISOString());
    await storage.insert(trx, context, turn, payload);
    await rememberInvoice(trx, context, turn.id, invoice.id);
    signal.throwIfAborted();
    return payload.ticket;
  });
}

export async function visibleInvoiceChatVoid(trx: Knex.Transaction, context: AuthorizationContext, turnId: string) {
  const row = await storage.read(trx, context, { turnId });
  if (!row) return undefined;
  try { return await visible(trx, context, row); }
  catch (error) {
    if (error instanceof AuthorizationAccessError || error instanceof InvoiceDraftConflictError ||
        error instanceof InvoiceDraftValidationError) return undefined;
    throw error;
  }
}
export async function readInvoiceChatVoid(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const binding = invoiceVoidChatBindingSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const row = await storage.read(trx, context, { id: binding.id });
    if (!row) throw new AuthorizationAccessError();
    if (digest(binding) !== digest(invoiceVoidChatBinding(row.payload.ticket))) throw conflict();
    return visible(trx, context, row);
  });
}
export async function operateInvoiceChatVoid(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = invoiceVoidChatDecisionSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const row = await storage.read(trx, context, { id: input.request.id }, true);
    if (!row) throw new AuthorizationAccessError();
    if (digest(input.request) !== digest(invoiceVoidChatBinding(row.payload.ticket))) throw conflict();
    if (row.state === "confirmed" || row.state === "cancelled") {
      if (input.decision !== (row.state === "confirmed" ? "confirm" : "cancel")) throw conflict();
      return { view: await visible(trx, context, row) };
    }
    if (row.state !== "pending") throw conflict();
    const current = await visible(trx, context, row);
    if (current.ticket.state !== "pending") throw conflict();
    const payload = invoiceVoidChatStoredSchema.parse(row.payload);
    if (input.decision === "confirm") {
      if (!payload.reason) throw new InvoiceDraftValidationError("Provide a reason and request a fresh review.");
      payload.receipt = await voidInvoice(trx, identity, enabled, {
        workspaceId: identity.workspaceId, invoiceId: payload.ticket.invoiceId,
        expectedSnapshotHash: payload.invoice.snapshotHash, reason: payload.reason,
      });
    }
    const state = input.decision === "confirm" ? "confirmed" : "cancelled";
    payload.ticket.state = state;
    await storage.save(trx, context, row, payload, state);
    return { view: await visible(trx, context, { ...row, state, payload }) };
  });
}
