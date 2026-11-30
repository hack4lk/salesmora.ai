import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  invoiceConversionChatBindingSchema, invoiceConversionChatDecisionSchema, invoiceConversionChatProposeSchema,
  invoiceConversionChatStoredSchema, invoiceConversionChatViewSchema,
  type AuthorizationContext, type InvoiceConversionChatStored, type InvoiceConversionChatTicket, type PermissionId,
} from "@salesmora/contracts";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { estimateProposalAuthority, estimateProposalDigest } from "../estimates/chat-proposals";
import { proposalStorage } from "../proposal-storage";
import { supersedeProposals } from "../chat-proposals";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";
import { invoiceChatProposalTurn } from "./chat-common";
import { InvoiceDraftConflictError, InvoiceDraftContextError, InvoiceDraftValidationError, readInvoiceDraft } from "./drafts";
import { convertEstimateToInvoiceDraft, readInvoiceConversionReview } from "./conversion";

const storage = proposalStorage("invoiceConversion", invoiceConversionChatStoredSchema);
const digest = estimateProposalDigest;
const identityFor = (context: AuthorizationContext) => ({ workspaceId: context.workspaceId, userId: context.userId });
const conflict = () => new InvoiceDraftConflictError();
type Row = WorkspaceIdentity & {
  id: string; threadId: string; turnId: string;
  state: "pending" | "confirmed" | "cancelled" | "superseded";
  payload: InvoiceConversionChatStored;
};
function binding(ticket: InvoiceConversionChatTicket) {
  return invoiceConversionChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, estimateId: ticket.estimateId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}
function inputHash(payload: InvoiceConversionChatStored) {
  const ticket = Object.fromEntries(Object.entries(payload.ticket).filter(([key]) => key !== "state" && key !== "inputHash"));
  return digest({ ticket, review: payload.review });
}
function command(payload: InvoiceConversionChatStored) {
  const review = payload.review;
  return {
    workspaceId: review.workspaceId, submissionId: payload.ticket.id, estimateId: review.estimateId,
    expectedVersion: review.expectedVersion, snapshotHash: review.snapshotHash,
    customerId: review.customer.id, expectedCustomerVersion: review.expectedCustomerVersion,
    parentType: review.parentType, parentId: review.parentId, expectedParentVersion: review.expectedParentVersion,
  };
}
async function visible(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = invoiceConversionChatStoredSchema.parse(row.payload);
  if (payload.ticket.id !== row.id || payload.ticket.inputHash !== inputHash(payload) ||
      payload.ticket.state !== row.state && !(row.state === "superseded" && payload.ticket.state === "pending") ||
      !await invoiceAssistantWorkspaceAllowed(trx, context) ||
      payload.ticket.authorizationVersion !== await estimateProposalAuthority(trx, context)) throw new AuthorizationAccessError();
  if ((await invoiceChatProposalTurn(trx, context, row.turnId, true)).threadId !== row.threadId) throw new AuthorizationAccessError();
  const review = await readInvoiceConversionReview(trx, identityFor(context), context.enabledPermissions, {
    workspaceId: context.workspaceId, estimateId: payload.ticket.estimateId,
  });
  if (digest(review) !== digest(payload.review)) throw conflict();
  if (row.state === "confirmed") {
    const saved = await trx("invoiceConversionReceipts").where({
      workspaceId: context.workspaceId, actorId: context.userId, submissionId: row.id,
    }).first("inputHash", "outcome", "invoiceId");
    const expectedHash = createHash("sha256").update(JSON.stringify(command(payload))).digest("hex");
    if (!saved || saved.inputHash !== expectedHash || !payload.receipt || saved.outcome !== payload.receipt.state ||
        (payload.receipt.state === "created" && saved.invoiceId !== payload.receipt.invoiceId)) throw conflict();
    if (payload.receipt.state === "created") await readInvoiceDraft(trx, identityFor(context), context.enabledPermissions, {
      workspaceId: context.workspaceId, invoiceId: payload.receipt.invoiceId,
    });
    return invoiceConversionChatViewSchema.parse(payload);
  }
  if (payload.receipt) throw conflict();
  return invoiceConversionChatViewSchema.parse({ ...payload, ticket: { ...payload.ticket,
    state: row.state === "pending" && Date.parse(payload.ticket.expiresAt) <= Date.now() ? "expired" : row.state } });
}
export async function proposeInvoiceChatConversion(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], turnId: string, raw: unknown, signal: AbortSignal,
) {
  const { request } = invoiceConversionChatProposeSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, true, async (trx, context) => {
    signal.throwIfAborted();
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const authorizationVersion = await estimateProposalAuthority(trx, context);
    const turn = await invoiceChatProposalTurn(trx, context, turnId, false);
    const message = (await trx("chatMessages").where({ turnId, role: "user" }).first<{ text: string }>("text"))?.text ?? "";
    if (!message.toLowerCase().split(/[^a-z0-9-]+/).includes(request.estimateRef.toLowerCase()))
      throw new InvoiceDraftValidationError("Provide the exact estimate number or ID.");
    let estimateId = request.estimateRef.toLowerCase();
    if (request.estimateRef.toUpperCase().startsWith("EST-")) {
      const number = Number(request.estimateRef.slice(4));
      if (!Number.isSafeInteger(number) || number < 1 || number > 2147483647)
        throw new InvoiceDraftValidationError("Provide a supported estimate number.");
      const rows = await trx("estimates").where({ workspaceId: context.workspaceId, estimateNumber: number, status: "accepted" })
        .whereNull("archivedAt").select<{ id: string }[]>("id").limit(2);
      if (rows.length !== 1) throw new AuthorizationAccessError();
      estimateId = rows[0].id;
    }
    const review = await readInvoiceConversionReview(trx, identity, enabled, { workspaceId: identity.workspaceId, estimateId });
    const now = new Date();
    const payload = invoiceConversionChatStoredSchema.parse({
      ticket: { id: randomUUID(), inputHash: "0".repeat(64), authorizationVersion, createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 900000).toISOString(), state: "pending",
        estimateId, snapshotHash: review.snapshotHash, actionType: "invoice.convert" },
      review, receipt: null,
    });
    payload.ticket.inputHash = inputHash(payload);
    await supersedeProposals(trx, context, turn.threadId, "invoiceConversion", now.toISOString());
    await storage.insert(trx, context, turn, payload);
    signal.throwIfAborted();
    return payload.ticket;
  });
}
export async function visibleInvoiceChatConversion(trx: Knex.Transaction, context: AuthorizationContext, turnId: string) {
  const row = await storage.read(trx, context, { turnId });
  if (!row) return undefined;
  try { return await visible(trx, context, row); }
  catch (error) {
    if (error instanceof AuthorizationAccessError || error instanceof InvoiceDraftConflictError || error instanceof InvoiceDraftContextError ||
        error instanceof InvoiceDraftValidationError) return undefined;
    throw error;
  }
}
export async function readInvoiceChatConversion(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const request = invoiceConversionChatBindingSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const row = await storage.read(trx, context, { id: request.id });
    if (!row) throw new AuthorizationAccessError();
    if (digest(request) !== digest(binding(row.payload.ticket))) throw conflict();
    return visible(trx, context, row);
  });
}
export async function operateInvoiceChatConversion(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = invoiceConversionChatDecisionSchema.parse(raw);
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
    const payload = invoiceConversionChatStoredSchema.parse(row.payload);
    if (input.decision === "confirm") payload.receipt = await convertEstimateToInvoiceDraft(trx, identity, enabled, command(payload));
    const state = input.decision === "confirm" ? "confirmed" : "cancelled";
    payload.ticket.state = state;
    await storage.save(trx, context, row, payload, state);
    return { view: await visible(trx, context, { ...row, state, payload }) };
  });
}
