import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  chatPageContextSchema, estimateIdSchema, invoiceDraftChatBindingSchema, invoiceDraftChatDecisionSchema, invoiceDraftChatProposeSchema,
  invoiceDraftChatStoredSchema, invoiceDraftChatViewSchema, invoiceDraftValuesSchema,
  type AuthorizationContext, type InvoiceDraftChatStored, type InvoiceDraftChatTicket, type InvoiceDraftValues, type PermissionId,
} from "@salesmora/contracts";
import { reviewInvoiceDraftAmounts } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { estimateProposalAuthority, estimateProposalDigest } from "../estimates/chat-proposals";
import { estimateParentContexts } from "../estimates/parent-context";
import { materialAccess } from "../materials/store";
import { proposalStorage } from "../proposal-storage";
import { supersedeProposals } from "../chat-proposals";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";
import { readInvoiceForAssistant } from "./assistant-read";
import { invoiceChatProposalTurn, rememberInvoiceProposalEvidence } from "./chat-common";
import { InvoiceDraftConflictError, InvoiceDraftContextError, InvoiceDraftValidationError,
  createInvoiceDraft, readInvoiceDraft, readInvoiceDraftEditorContext, updateInvoiceDraft } from "./drafts";
import { readInvoiceCreationSeed } from "./intake";
import { invoiceChatDraftValues } from "./chat-draft-values";

const storage = proposalStorage("invoiceDraft", invoiceDraftChatStoredSchema);
const digest = estimateProposalDigest;
const identityFor = (context: AuthorizationContext) => ({ workspaceId: context.workspaceId, userId: context.userId });
const conflict = () => new InvoiceDraftConflictError();
type Row = WorkspaceIdentity & {
  id: string; threadId: string; turnId: string;
  state: "pending" | "confirmed" | "cancelled" | "superseded";
  payload: InvoiceDraftChatStored;
};
function binding(ticket: InvoiceDraftChatTicket) {
  return invoiceDraftChatBindingSchema.parse({ id: ticket.id, actionType: ticket.actionType,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion });
}
function inputHash(payload: InvoiceDraftChatStored) {
  const ticket = Object.fromEntries(Object.entries(payload.view.ticket).filter(([key]) => key !== "state" && key !== "inputHash"));
  return digest({ ...payload, view: { ...payload.view, ticket, receipt: null } });
}
async function version(trx: Knex.Transaction, context: AuthorizationContext, type: keyof typeof estimateParentContexts, id: string) {
  const row = await trx(estimateParentContexts[type].table).where({ workspaceId: context.workspaceId, id }).first("version");
  if (!row) throw new AuthorizationAccessError();
  return Number(row.version);
}
async function catalogStamp(trx: Knex.Transaction, context: AuthorizationContext, values: InvoiceDraftValues) {
  const snapshots = values.items.flatMap(item => item.catalog ? [item.catalog] : []);
  const ids = [...new Set(snapshots.map(item => item.id))].sort();
  const rows = ids.length ? await trx("materialCatalog").where({ workspaceId: context.workspaceId, status: "active" })
    .whereNull("archivedAt").whereIn("id", ids).orderBy("id")
    .select<{ id: string; name: string; unit: string; sku: string; version: string }[]>(
      "id", "name", "unit", "sku", trx.raw("xmin::text AS version")) : [];
  if (rows.length !== ids.length || snapshots.some(item => {
    const row = rows.find(candidate => candidate.id === item.id);
    return !row || row.name !== item.name || row.unit !== item.unit || row.sku !== item.sku;
  })) throw new InvoiceDraftValidationError("A saved catalog item changed. Review it in the invoice editor.");
  return digest(rows);
}
async function visible(trx: Knex.Transaction, context: AuthorizationContext, row: Row) {
  const payload = invoiceDraftChatStoredSchema.parse(row.payload), view = payload.view;
  if (view.ticket.id !== row.id || view.workspaceId !== context.workspaceId || view.ticket.inputHash !== inputHash(payload) ||
      view.ticket.state !== row.state && !(row.state === "superseded" && view.ticket.state === "pending") ||
      !await invoiceAssistantWorkspaceAllowed(trx, context) ||
      view.ticket.authorizationVersion !== await estimateProposalAuthority(trx, context)) throw new AuthorizationAccessError();
  if ((await invoiceChatProposalTurn(trx, context, row.turnId, true)).threadId !== row.threadId) throw new AuthorizationAccessError();
  if (payload.customerVersion !== await version(trx, context, "customer", view.customerId) ||
      payload.parentVersion !== await version(trx, context, view.parent.type, view.parent.id)) throw conflict();
  if (payload.catalogStamp !== await catalogStamp(trx, context, view.proposed)) throw conflict();
  const identity = identityFor(context);
  if (view.ticket.actionType === "invoice.create") {
    const seed = await readInvoiceCreationSeed(trx, identity, context.enabledPermissions, {
      workspaceId: context.workspaceId, customerId: view.customerId, parentType: view.parent.type, parentId: view.parent.id,
    });
    if (digest(seed.parent) !== digest(view.parent) || digest(seed.members) !== digest(view.members)) throw conflict();
  } else {
    if (!view.current) throw conflict();
    const editor = await readInvoiceDraftEditorContext(trx, identity, context.enabledPermissions, {
      workspaceId: context.workspaceId, invoiceId: view.current.id,
    });
    if (digest(editor.parent) !== digest(view.parent) || digest(editor.members) !== digest(view.members)) throw conflict();
  }
  if (row.state === "confirmed") {
    if (!view.receipt) throw conflict();
    const saved = await readInvoiceDraft(trx, identity, context.enabledPermissions, {
      workspaceId: context.workspaceId, invoiceId: view.receipt.id,
    });
    if (view.ticket.actionType === "invoice.update" && !saved.canEdit ||
        saved.version !== view.receipt.version || saved.updatedAt !== view.receipt.updatedAt) throw conflict();
    if (view.ticket.actionType === "invoice.create") {
      const created = await trx("invoices").where({ workspaceId: context.workspaceId, id: saved.id,
        submissionId: row.id, createdBy: context.userId }).first("id");
      if (!created) throw conflict();
    }
    return invoiceDraftChatViewSchema.parse(view);
  }
  if (view.current) {
    const current = await readInvoiceDraft(trx, identity, context.enabledPermissions, {
      workspaceId: context.workspaceId, invoiceId: view.current.id,
    });
    if (!current.canEdit || digest(current) !== digest(view.current)) throw conflict();
  }
  if (view.receipt) throw conflict();
  return invoiceDraftChatViewSchema.parse({ ...view, ticket: { ...view.ticket,
    state: row.state === "pending" && Date.parse(view.ticket.expiresAt) <= Date.now() ? "expired" : row.state } });
}
async function parentId(trx: Knex.Transaction, context: AuthorizationContext, type: "customer" | "lead" | "job", ref: string) {
  const query = trx(estimateParentContexts[type].table).where({ workspaceId: context.workspaceId });
  const number = ref.match(/^(CU|LD|J)-(\d+)$/i);
  if (number) {
    const prefix = type === "customer" ? "CU" : type === "lead" ? "LD" : "J";
    const value = Number(number[2]);
    if (number[1].toUpperCase() !== prefix || !Number.isSafeInteger(value) || value < 1 || value > 2147483647)
      throw new InvoiceDraftValidationError("Provide a matching customer, Lead or Job number.");
    query.where(type === "customer" ? "customerNumber" : type === "lead" ? "leadNumber" : "jobNumber", value);
  } else if (estimateIdSchema.safeParse(ref).success) query.where("id", ref);
  else if (type === "customer") query.whereRaw("lower(name) = lower(?)", [ref]);
  else throw new InvoiceDraftValidationError("Provide an exact Lead or Job number or ID.");
  const rows = await query.select<{ id: string; customerId?: string | null }[]>("id", ...(type === "customer" ? [] : ["customerId"])).limit(2);
  if (rows.length !== 1) throw new InvoiceDraftValidationError("Choose one exact accessible customer or linked record.");
  return { id: rows[0].id, customerId: type === "customer" ? rows[0].id : rows[0].customerId };
}
export async function proposeInvoiceChatDraft(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], turnId: string, raw: unknown, signal: AbortSignal,
) {
  const { request } = invoiceDraftChatProposeSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, true, async (trx, context) => {
    signal.throwIfAborted();
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const authorizationVersion = await estimateProposalAuthority(trx, context);
    const turn = await invoiceChatProposalTurn(trx, context, turnId, false);
    const message = (await trx("chatMessages").where({ turnId, role: "user" }).first<{ text: string }>("text"))?.text ?? "";
    let parent, members, customerId, current = null;
    if (request.operation === "create") {
      if (!request.parentType || !request.parentRef || request.invoiceRef || !message.includes(request.parentRef))
        throw new InvoiceDraftValidationError("Provide the exact customer, Lead or Job reference in your request.");
      const resolved = await parentId(trx, context, request.parentType, request.parentRef);
      if (!resolved.customerId) throw new InvoiceDraftValidationError("Choose a record linked to an existing customer.");
      const seed = await readInvoiceCreationSeed(trx, identity, enabled, { workspaceId: identity.workspaceId,
        customerId: resolved.customerId, parentType: request.parentType, parentId: resolved.id });
      ({ parent, members, customerId } = seed);
    } else {
      if (request.parentType || request.parentRef) throw new InvoiceDraftValidationError("Specify only the Draft invoice to update.");
      const page = chatPageContextSchema.parse(turn.pageContext);
      const selected = turn.surfaceKey === "invoice.detail" ? page.recordRefs?.find(ref => ref.type === "invoice")?.id : undefined;
      const ref = request.invoiceRef ?? selected;
      if (!ref || ref.toLowerCase() !== selected?.toLowerCase() &&
          !message.toLowerCase().split(/[^a-z0-9-]+/).includes(ref.toLowerCase()))
        throw new InvoiceDraftValidationError("Provide the exact invoice ID or select its page.");
      const invoice = await readInvoiceForAssistant(trx, context, ref);
      if (!invoice || invoice.status !== "draft") throw new InvoiceDraftValidationError("Choose a saved Draft invoice.");
      current = await readInvoiceDraft(trx, identity, enabled, { workspaceId: identity.workspaceId, invoiceId: invoice.id });
      if (!current.canEdit) throw new AuthorizationAccessError();
      const editor = await readInvoiceDraftEditorContext(trx, identity, enabled, { workspaceId: identity.workspaceId, invoiceId: invoice.id });
      if (!editor.parent) throw new InvoiceDraftContextError();
      ({ parent, members } = editor);
      customerId = current.customerId;
      await rememberInvoiceProposalEvidence(trx, context, turn.id, invoice.id);
    }
    const baseline = current?.values ?? invoiceDraftValuesSchema.parse({
      details: { name: request.changes.name || "New invoice", recipientName: parent.contactName || parent.customer?.name || "",
        recipientEmail: parent.recipientEmail, serviceAddress: parent.serviceAddress, ownerId: context.userId },
      items: [], totals: { discount: { type: "none" }, taxRate: "0" },
      terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
      scope: "", internalNotes: "", paymentLink: "",
    });
    if (!current && (!request.changes.name || !message.includes(request.changes.name)))
      throw new InvoiceDraftValidationError("Provide an explicit name for the invoice Draft.");
    const proposed = await invoiceChatDraftValues(baseline, request, message, async ref => {
      const access = materialAccess(context);
      if (!access.read || !access.viewPrices) throw new AuthorizationAccessError();
      const matches = await trx("materialCatalog").where({ workspaceId: context.workspaceId, status: "active" })
        .whereNull("archivedAt").andWhere(query =>
          query.whereRaw("lower(name) = lower(?)", [ref]).orWhereRaw("lower(sku) = lower(?)", [ref]))
        .limit(2).select<{ id: string; name: string; unit: string; sku: string; priceCents: number | null }[]>(
          "id", "name", "unit", "sku", "priceCents");
      if (matches.length !== 1 || matches[0].priceCents === null)
        throw new InvoiceDraftValidationError("Choose one exact accessible catalog item with a selling price.");
      return { ...matches[0], unitPrice: (Number(matches[0].priceCents) / 100).toFixed(2) };
    });
    if (!reviewInvoiceDraftAmounts(proposed).valid) throw new InvoiceDraftValidationError("Correct the invoice amounts before review.");
    if (current && digest(current.values) === digest(proposed)) throw new InvoiceDraftValidationError("There are no invoice changes to review.");
    const now = new Date();
    const payload = invoiceDraftChatStoredSchema.parse({
      view: { ticket: { id: randomUUID(), actionType: request.operation === "create" ? "invoice.create" : "invoice.update",
        inputHash: "0".repeat(64), authorizationVersion, createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 900000).toISOString(), state: "pending" },
      workspaceId: context.workspaceId, customerId, parent, members, current, proposed, receipt: null },
      customerVersion: await version(trx, context, "customer", customerId),
      parentVersion: await version(trx, context, parent.type, parent.id),
      catalogStamp: await catalogStamp(trx, context, proposed),
    });
    payload.view.ticket.inputHash = inputHash(payload);
    await supersedeProposals(trx, context, turn.threadId, "invoiceDraft", now.toISOString());
    await storage.insert(trx, context, turn, payload);
    signal.throwIfAborted();
    return payload.view.ticket;
  });
}
export async function visibleInvoiceChatDraft(trx: Knex.Transaction, context: AuthorizationContext, turnId: string) {
  const row = await storage.read(trx, context, { turnId });
  if (!row) return undefined;
  try { return await visible(trx, context, row); }
  catch (error) {
    if (error instanceof AuthorizationAccessError || error instanceof InvoiceDraftConflictError ||
        error instanceof InvoiceDraftContextError || error instanceof InvoiceDraftValidationError) return undefined;
    throw error;
  }
}
export async function readInvoiceChatDraft(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const request = invoiceDraftChatBindingSchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const row = await storage.read(trx, context, { id: request.id });
    if (!row) throw new AuthorizationAccessError();
    if (digest(request) !== digest(binding(row.payload.view.ticket))) throw conflict();
    return visible(trx, context, row);
  });
}
export async function operateInvoiceChatDraft(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = invoiceDraftChatDecisionSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const row = await storage.read(trx, context, { id: input.request.id }, true);
    if (!row) throw new AuthorizationAccessError();
    if (digest(input.request) !== digest(binding(row.payload.view.ticket))) throw conflict();
    if (row.state === "confirmed" || row.state === "cancelled") {
      if (input.decision !== (row.state === "confirmed" ? "confirm" : "cancel")) throw conflict();
      return { view: await visible(trx, context, row) };
    }
    if (row.state !== "pending" || (await visible(trx, context, row)).ticket.state !== "pending") throw conflict();
    const payload = invoiceDraftChatStoredSchema.parse(row.payload), view = payload.view;
    if (input.decision === "confirm") {
      view.receipt = view.current
        ? await updateInvoiceDraft(trx, identity, enabled, { workspaceId: identity.workspaceId, invoiceId: view.current.id,
          expectedVersion: view.current.version, values: view.proposed })
        : await createInvoiceDraft(trx, identity, enabled, { workspaceId: identity.workspaceId, submissionId: row.id,
          customerId: view.customerId, parentType: view.parent.type, parentId: view.parent.id, values: view.proposed });
    }
    const state = input.decision === "confirm" ? "confirmed" : "cancelled";
    view.ticket.state = state;
    await storage.save(trx, context, row, payload, state);
    return { view: await visible(trx, context, { ...row, state, payload }) };
  });
}
