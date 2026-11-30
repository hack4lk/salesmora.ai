import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  chatPageContextSchema, invoicePaymentChatBindingSchema, invoicePaymentChatDecisionSchema,
  invoicePaymentChatProposeSchema, invoicePaymentChatStoredSchema, invoicePaymentChatViewSchema,
  type AuthorizationContext, type InvoicePaymentChatStored, type InvoicePaymentChatTicket, type PermissionId,
} from "@salesmora/contracts";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { estimateProposalAuthority, estimateProposalDigest } from "../estimates/chat-proposals";
import { proposalStorage } from "../proposal-storage";
import { supersedeProposals } from "../chat-proposals";
import { readInvoiceForAssistant } from "./assistant-read";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";
import { invoiceChatProposalTurn, rememberInvoiceProposalEvidence } from "./chat-common";
import { InvoiceDraftConflictError, InvoiceDraftValidationError } from "./drafts";
import { mutateInvoicePayment, readInvoicePayment } from "./payments";

const storage = proposalStorage("invoicePayment", invoicePaymentChatStoredSchema);
const digest = estimateProposalDigest;
const identityFor = (context: AuthorizationContext) => ({ workspaceId: context.workspaceId, userId: context.userId });
const conflict = () => new InvoiceDraftConflictError();
type Row = WorkspaceIdentity & {
  id: string; threadId: string; turnId: string;
  state: "pending" | "confirmed" | "cancelled" | "superseded";
  payload: InvoicePaymentChatStored;
};

export function invoicePaymentChatBinding(ticket: InvoicePaymentChatTicket) {
  return invoicePaymentChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, invoiceId: ticket.invoiceId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}
function inputHash(payload: InvoicePaymentChatStored) {
  const ticket = Object.fromEntries(Object.entries(payload.ticket).filter(([key]) => key !== "state" && key !== "inputHash"));
  return digest({ ticket, invoice: payload.invoice, paymentDate: payload.paymentDate, amount: payload.amount, reason: payload.reason });
}
function exactNumber(message: string, value: string) {
  let index = message.indexOf(value);
  while (index !== -1) {
    const before = message[index - 1] ?? "", after = message[index + value.length] ?? "";
    if (!/[0-9.,-]/.test(before) && !/[0-9.,-]/.test(after)) return true;
    index = message.indexOf(value, index + 1);
  }
  return false;
}
function amountCents(amount: string) {
  const [whole, fraction = ""] = amount.replace(/^\$/, "").split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}
async function checked(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = invoicePaymentChatStoredSchema.parse(row.payload);
  if (payload.ticket.id !== row.id || payload.ticket.inputHash !== inputHash(payload) ||
      payload.ticket.state !== row.state && !(row.state === "superseded" && payload.ticket.state === "pending") ||
      !await invoiceAssistantWorkspaceAllowed(trx, context) ||
      payload.ticket.authorizationVersion !== await estimateProposalAuthority(trx, context)) throw new AuthorizationAccessError();
  if ((await invoiceChatProposalTurn(trx, context, row.turnId, true)).threadId !== row.threadId) throw new AuthorizationAccessError();
  return payload;
}
async function visible(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = await checked(trx, context, row);
  const current = await readInvoicePayment(trx, identityFor(context), context.enabledPermissions, {
    workspaceId: context.workspaceId, invoiceId: payload.ticket.invoiceId,
  });
  if (!current.canManagePayments || current.snapshotHash !== payload.invoice.snapshotHash) throw conflict();
  if (row.state === "confirmed") {
    const receipt = payload.receipt;
    const event = receipt && await trx("invoicePaymentEvents").where({
      workspaceId: context.workspaceId, invoiceId: current.invoiceId, id: receipt.eventId,
      actorId: context.userId, action: receipt.action,
    }).first("id", "amountCents", "paymentDate", "reason", "reversesEventId");
    const eventDate = event?.paymentDate instanceof Date ? event.paymentDate.toISOString().slice(0, 10)
      : typeof event?.paymentDate === "string" ? event.paymentDate.slice(0, 10) : null;
    if (!event || Number(event.amountCents) !== payload.invoice.totalCents ||
        (receipt?.action === "recorded" ? eventDate !== payload.paymentDate :
          event.reversesEventId !== payload.invoice.currentPaymentId || event.reason !== payload.reason)) throw conflict();
    return invoicePaymentChatViewSchema.parse({ ...payload, invoice: current });
  }
  if (digest(current) !== digest(payload.invoice) || payload.receipt) throw conflict();
  return invoicePaymentChatViewSchema.parse({ ...payload, ticket: { ...payload.ticket,
    state: row.state === "pending" && Date.parse(payload.ticket.expiresAt) <= Date.now() ? "expired" : row.state } });
}

export async function proposeInvoiceChatPayment(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], turnId: string, raw: unknown, signal: AbortSignal,
) {
  const { request } = invoicePaymentChatProposeSchema.parse(raw);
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
    if (request.operation === "record" &&
        (request.paymentDate && !exactNumber(message, request.paymentDate) || request.amount && !exactNumber(message, request.amount)))
      throw new InvoiceDraftValidationError("Quote the payment date and amount from your current message.");
    if (request.operation === "reverse" && request.reason !== null && !message.includes(request.reason))
      throw new InvoiceDraftValidationError("Quote a reason supplied in your current message.");
    const invoice = await readInvoiceForAssistant(trx, context, ref);
    if (!invoice) throw new AuthorizationAccessError();
    const review = await readInvoicePayment(trx, identity, enabled, { workspaceId: identity.workspaceId, invoiceId: invoice.id });
    if (!review.canManagePayments) throw new AuthorizationAccessError();
    if (request.operation === "record" ? !["unpaid", "overdue"].includes(review.status) : review.status !== "paid")
      throw new InvoiceDraftValidationError("This invoice is not eligible for that payment action.");
    if (request.operation === "record" && request.amount && amountCents(request.amount) !== BigInt(review.totalCents))
      throw new InvoiceDraftValidationError("Only the full invoice amount can be recorded.");
    const now = new Date();
    const payload = invoicePaymentChatStoredSchema.parse({
      ticket: { id: randomUUID(), inputHash: "0".repeat(64), authorizationVersion, createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 900000).toISOString(), state: "pending",
        invoiceId: invoice.id, snapshotHash: review.snapshotHash,
        actionType: request.operation === "record" ? "invoice.payment.record" : "invoice.payment.reverse" },
      invoice: review, paymentDate: request.operation === "record" ? request.paymentDate : null,
      amount: request.operation === "record" ? request.amount : null,
      reason: request.operation === "reverse" ? request.reason?.trim() ?? null : null, receipt: null,
    });
    payload.ticket.inputHash = inputHash(payload);
    await supersedeProposals(trx, context, turn.threadId, "invoicePayment", now.toISOString());
    await storage.insert(trx, context, turn, payload);
    await rememberInvoiceProposalEvidence(trx, context, turn.id, invoice.id);
    signal.throwIfAborted();
    return payload.ticket;
  });
}

export async function visibleInvoiceChatPayment(trx: Knex.Transaction, context: AuthorizationContext, turnId: string) {
  const row = await storage.read(trx, context, { turnId });
  if (!row) return undefined;
  try { return await visible(trx, context, row); }
  catch (error) {
    if (error instanceof AuthorizationAccessError || error instanceof InvoiceDraftConflictError ||
        error instanceof InvoiceDraftValidationError) return undefined;
    throw error;
  }
}
export async function readInvoiceChatPayment(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const binding = invoicePaymentChatBindingSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const row = await storage.read(trx, context, { id: binding.id });
    if (!row) throw new AuthorizationAccessError();
    if (digest(binding) !== digest(invoicePaymentChatBinding(row.payload.ticket))) throw conflict();
    return visible(trx, context, row);
  });
}
export async function operateInvoiceChatPayment(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = invoicePaymentChatDecisionSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const row = await storage.read(trx, context, { id: input.request.id }, true);
    if (!row) throw new AuthorizationAccessError();
    if (digest(input.request) !== digest(invoicePaymentChatBinding(row.payload.ticket))) throw conflict();
    if (row.state === "confirmed" || row.state === "cancelled") {
      if (input.decision !== (row.state === "confirmed" ? "confirm" : "cancel")) throw conflict();
      return { view: await visible(trx, context, row) };
    }
    if (row.state !== "pending" || (await visible(trx, context, row)).ticket.state !== "pending") throw conflict();
    const payload = invoicePaymentChatStoredSchema.parse(row.payload);
    if (input.decision === "confirm") {
      const base = { workspaceId: identity.workspaceId, invoiceId: payload.ticket.invoiceId,
        expectedSnapshotHash: payload.invoice.snapshotHash };
      if (payload.ticket.actionType === "invoice.payment.record") {
        if (!payload.paymentDate || !payload.amount || amountCents(payload.amount) !== BigInt(payload.invoice.totalCents))
          throw new InvoiceDraftValidationError("Provide the full amount and payment date and request a fresh review.");
        payload.receipt = await mutateInvoicePayment(trx, identity, enabled, { ...base, action: "record", paymentDate: payload.paymentDate });
      } else {
        if (!payload.reason || !payload.invoice.currentPaymentId)
          throw new InvoiceDraftValidationError("Provide a reason and request a fresh review.");
        payload.receipt = await mutateInvoicePayment(trx, identity, enabled, {
          ...base, action: "reverse", expectedPaymentId: payload.invoice.currentPaymentId, reason: payload.reason,
        });
      }
    }
    const state = input.decision === "confirm" ? "confirmed" : "cancelled";
    payload.ticket.state = state;
    await storage.save(trx, context, row, payload, state);
    return { view: await visible(trx, context, { ...row, state, payload }) };
  });
}
