import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  chatPageContextSchema, invoiceSendChatBindingSchema, invoiceSendChatDecisionSchema,
  invoiceSendChatProposeSchema, invoiceSendChatStoredSchema, invoiceSendChatViewSchema,
  type AuthorizationContext, type InvoiceSendChatStored, type InvoiceSendChatTicket, type PermissionId,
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
import { createInvoiceDelivery, readInvoiceDelivery } from "./delivery";
import { readIssuedInvoice } from "./issuance";

const storage = proposalStorage("invoiceSend", invoiceSendChatStoredSchema);
const digest = estimateProposalDigest;
const identityFor = (context: AuthorizationContext) => ({ workspaceId: context.workspaceId, userId: context.userId });
const conflict = () => new InvoiceDraftConflictError();
type Row = WorkspaceIdentity & {
  id: string; threadId: string; turnId: string;
  state: "pending" | "confirmed" | "cancelled" | "superseded";
  payload: InvoiceSendChatStored;
};
function binding(ticket: InvoiceSendChatTicket) {
  return invoiceSendChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, invoiceId: ticket.invoiceId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}
function inputHash(payload: InvoiceSendChatStored) {
  const ticket = Object.fromEntries(Object.entries(payload.ticket).filter(([key]) => key !== "state" && key !== "inputHash"));
  return digest({ ticket, invoice: payload.invoice, delivery: payload.delivery, recipientEmail: payload.recipientEmail });
}
async function visible(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = invoiceSendChatStoredSchema.parse(row.payload);
  if (payload.ticket.id !== row.id || payload.ticket.inputHash !== inputHash(payload) ||
      payload.ticket.state !== row.state && !(row.state === "superseded" && payload.ticket.state === "pending") ||
      !await invoiceAssistantWorkspaceAllowed(trx, context) ||
      payload.ticket.authorizationVersion !== await estimateProposalAuthority(trx, context) ||
      !authorize(context, { permission: "invoices.send", resource: {
        kind: "invoice", id: payload.ticket.invoiceId, workspaceId: context.workspaceId,
      } }).allowed) throw new AuthorizationAccessError();
  if ((await invoiceChatProposalTurn(trx, context, row.turnId, true)).threadId !== row.threadId) throw new AuthorizationAccessError();
  const query = { workspaceId: context.workspaceId, invoiceId: payload.ticket.invoiceId };
  const invoice = await readIssuedInvoice(trx, identityFor(context), context.enabledPermissions, query);
  const delivery = await readInvoiceDelivery(trx, identityFor(context), context.enabledPermissions, query);
  if (!delivery.canSend || !delivery.deliveryAvailable || digest(invoice) !== digest(payload.invoice)) throw conflict();
  if (row.state === "confirmed") {
    const saved = await trx("invoiceDeliveries").where({ ...query, requestedBy: context.userId,
      idempotencyKey: `invoice-delivery-${row.id}` }).first("id", "recipient", "status");
    if (!saved || !payload.receipt || saved.id !== payload.receipt.deliveryId ||
        saved.recipient !== payload.recipientEmail || !["queued", "sent", "failed"].includes(saved.status)) throw conflict();
    return invoiceSendChatViewSchema.parse({ ...payload, receipt: { ...payload.receipt, state: saved.status } });
  }
  if (digest(delivery) !== digest(payload.delivery) || payload.receipt) throw conflict();
  return invoiceSendChatViewSchema.parse({ ...payload, ticket: { ...payload.ticket,
    state: row.state === "pending" && Date.parse(payload.ticket.expiresAt) <= Date.now() ? "expired" : row.state } });
}
export async function proposeInvoiceChatSend(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], turnId: string, raw: unknown, signal: AbortSignal,
) {
  const { request } = invoiceSendChatProposeSchema.parse(raw);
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
    const emails: string[] = message.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
    if (request.recipientEmail && !emails.includes(request.recipientEmail))
      throw new InvoiceDraftValidationError("Quote the recipient email from your current message.");
    const source = await readInvoiceForAssistant(trx, context, ref);
    if (!source) throw new AuthorizationAccessError();
    if (source.status === "draft" || source.status === "void")
      throw new InvoiceDraftValidationError("Only an active issued invoice can be sent.");
    const query = { workspaceId: identity.workspaceId, invoiceId: source.id };
    const invoice = await readIssuedInvoice(trx, identity, enabled, query);
    const delivery = await readInvoiceDelivery(trx, identity, enabled, query);
    if (!delivery.canSend || !delivery.deliveryAvailable) throw new AuthorizationAccessError();
    if (delivery.delivery.state === "queued") throw new InvoiceDraftValidationError("Wait for the queued email to finish before sending again.");
    const recipientEmail = request.recipientEmail ?? delivery.recipientEmail;
    if (!recipientEmail) throw new InvoiceDraftValidationError("Provide a recipient email and request a fresh review.");
    const now = new Date();
    const payload = invoiceSendChatStoredSchema.parse({
      ticket: { id: randomUUID(), inputHash: "0".repeat(64), authorizationVersion, createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 900000).toISOString(), state: "pending",
        invoiceId: source.id, snapshotHash: invoice.snapshotHash, actionType: "invoice.send" },
      invoice, delivery, recipientEmail, receipt: null,
    });
    payload.ticket.inputHash = inputHash(payload);
    await supersedeProposals(trx, context, turn.threadId, "invoiceSend", now.toISOString());
    await storage.insert(trx, context, turn, payload);
    await rememberInvoiceProposalEvidence(trx, context, turn.id, source.id);
    signal.throwIfAborted();
    return payload.ticket;
  });
}
export async function visibleInvoiceChatSend(trx: Knex.Transaction, context: AuthorizationContext, turnId: string) {
  const row = await storage.read(trx, context, { turnId });
  if (!row) return undefined;
  try { return await visible(trx, context, row); }
  catch (error) {
    if (error instanceof AuthorizationAccessError || error instanceof InvoiceDraftConflictError ||
        error instanceof InvoiceDraftValidationError) return undefined;
    throw error;
  }
}
export async function readInvoiceChatSend(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const request = invoiceSendChatBindingSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const row = await storage.read(trx, context, { id: request.id });
    if (!row) throw new AuthorizationAccessError();
    if (digest(request) !== digest(binding(row.payload.ticket))) throw conflict();
    return visible(trx, context, row);
  });
}
export async function operateInvoiceChatSend(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = invoiceSendChatDecisionSchema.parse(raw);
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
    const payload = invoiceSendChatStoredSchema.parse(row.payload);
    if (input.decision === "confirm") payload.receipt = await createInvoiceDelivery(trx, identity, enabled, {
      workspaceId: identity.workspaceId, invoiceId: payload.ticket.invoiceId, expectedSnapshotHash: payload.ticket.snapshotHash,
      recipientEmail: payload.recipientEmail, submissionId: payload.ticket.id,
    });
    const state = input.decision === "confirm" ? "confirmed" : "cancelled";
    payload.ticket.state = state;
    await storage.save(trx, context, row, payload, state);
    return { view: await visible(trx, context, { ...row, state, payload }) };
  });
}
