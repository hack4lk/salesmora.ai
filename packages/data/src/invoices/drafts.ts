import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  aiInvoiceDraftInputs, createInvoiceDraftSchema, deleteInvoiceDraftSchema, invoiceDraftValuesSchema, resolveInvoiceDraftCreationSchema, updateInvoiceDraftSchema,
  type AIInvoiceDraftFields, type AIReadAuthority, type AuthorizationContext, type InvoiceDraftValues, type PermissionId,
} from "@salesmora/contracts";
import { authorize, initialInvoiceDraftValues, parseEstimateDecimal, resolveAuthorizedCollectionScope, reviewInvoiceDraftAmounts } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { memberOptions, readDocumentParentInTransaction } from "../estimates/drafts";
import { scopedJobQuery } from "../jobs/query";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";

export class InvoiceDraftConflictError extends Error {
  constructor(message = "This invoice changed. Reload its current details before saving.") { super(message); }
}
export class InvoiceDraftContextError extends Error {
  constructor() { super("The customer or linked record changed. Restore the original relationship before editing."); }
}
export class InvoiceDraftCancelledError extends Error {
  constructor() { super("This invoice creation was cancelled."); }
}
export class InvoiceDraftValidationError extends Error {}

type InvoiceRow = {
  id: string; workspaceId: string; customerId: string; parentType: "customer" | "lead" | "job";
  leadId: string | null; jobId: string | null; ownerId: string | null; name: string;
  recipientName: string; recipientEmail: string; serviceAddress: string; scope: string;
  message: string; paymentTerms: string; termsNote: string; internalNotes: string; paymentLink: string;
  issueDate: string | null; dueDate: string | null; discountType: "none" | "percent" | "amount";
  discountValue: string; taxRateMilliPercent: number; version: number; submissionHash: string;
  totalCents: string | null;
  createdBy: string | null; submissionId: string; createdAt: Date; updatedAt: Date;
};
type ItemRow = {
  description: string; quantity: string; unitPriceCents: number; taxable: boolean; included: boolean;
  catalogId: string | null; catalogName: string | null; unit: string | null; sku: string | null;
};
type Parent = Pick<InvoiceRow, "customerId" | "parentType" | "leadId" | "jobId">;
function submissionParent(input: { customerId: string; parentType: Parent["parentType"]; parentId: string }): Parent {
  return { customerId: input.customerId, parentType: input.parentType,
    leadId: input.parentType === "lead" ? input.parentId : null, jobId: input.parentType === "job" ? input.parentId : null };
}
function submissionHash(parent: Parent, values: InvoiceDraftValues) {
  return hashInput({ parent, values });
}
const hashInput = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

const resource = (context: AuthorizationContext, id: string) =>
  ({ kind: "invoice" as const, id, workspaceId: context.workspaceId });
function permit(context: AuthorizationContext, permission: PermissionId, id: string) {
  if (!authorize(context, { permission, resource: resource(context, id) }).allowed) throw new AuthorizationAccessError();
}
function readScope(context: AuthorizationContext) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!scope.allowed || scope.scope !== "workspace") throw new AuthorizationAccessError();
}
export function requireInvoiceCreation(context: AuthorizationContext, id: string) {
  readScope(context);
  permit(context, "invoices.create", id);
}
export function requireInvoiceRead(context: AuthorizationContext, id: string) {
  readScope(context);
  permit(context, "invoices.read", id);
}
export function mayIssueInvoice(context: AuthorizationContext, id: string) {
  return authorize(context, { permission: "invoices.issue", resource: resource(context, id) }).allowed;
}
function mayDeleteInvoiceDraft(context: AuthorizationContext, id: string) {
  return (context.membership.role === "owner" || context.membership.role === "admin") &&
    authorize(context, { permission: "invoices.update", resource: resource(context, id) }).allowed;
}
function assertWorkspace(identity: WorkspaceIdentity, workspaceId: string) {
  if (identity.workspaceId !== workspaceId) throw new AuthorizationAccessError();
}

async function hasConversionSubmission(trx: Knex.Transaction, context: AuthorizationContext, submissionId: string) {
  return !!await trx("invoiceConversionReceipts").where({ workspaceId: context.workspaceId, submissionId })
    .where(query => query.where({ actorId: context.userId }).orWhereNot("outcome", "cancelled"))
    .first("id");
}

async function contextStatus(trx: Knex.Transaction, context: AuthorizationContext, parent: Parent, lock: boolean) {
  const customerScope = resolveAuthorizedCollectionScope(context, "customers.read");
  if (!customerScope.allowed || customerScope.scope !== "workspace") return "denied" as const;
  const customerQuery = trx("customers").where({ workspaceId: context.workspaceId, id: parent.customerId });
  if (lock) customerQuery.forShare();
  const customer = await customerQuery.first<{ archivedAt: Date | null }>("archivedAt");
  if (!customer || customer.archivedAt) return "changed" as const;
  if (parent.parentType === "customer") return "ready" as const;

  if (parent.parentType === "lead") {
    const query = trx("leads").where({ workspaceId: context.workspaceId, id: parent.leadId });
    if (lock) query.forShare();
    const lead = await query.first<{ id: string; ownerId: string | null; customerId: string | null }>("id", "ownerId", "customerId");
    if (!lead) return "changed" as const;
    if (!authorize(context, { permission: "leads.read", resource: {
      kind: "lead", id: lead.id, workspaceId: context.workspaceId, ownerId: lead.ownerId,
    } }).allowed) return "denied" as const;
    return lead.customerId === parent.customerId ? "ready" as const : "changed" as const;
  }

  const query = trx("jobs").where({ workspaceId: context.workspaceId, id: parent.jobId });
  if (lock) query.forShare();
  const job = await query.first<{ id: string; primaryOwnerId: string | null; customerId: string | null }>(
    "id", "primaryOwnerId", "customerId",
  );
  if (!job) return "changed" as const;
  const teamUserIds: string[] = await trx("jobTeamMembers").where({ workspaceId: context.workspaceId, jobId: job.id }).pluck("userId");
  if (!authorize(context, { permission: "jobs.read", resource: {
    kind: "job", id: job.id, workspaceId: context.workspaceId, ownerId: job.primaryOwnerId, teamUserIds,
  } }).allowed) return "denied" as const;
  return job.customerId === parent.customerId ? "ready" as const : "changed" as const;
}

export async function requireCurrentContext(trx: Knex.Transaction, context: AuthorizationContext, parent: Parent) {
  const status = await contextStatus(trx, context, parent, true);
  if (status === "denied") throw new AuthorizationAccessError();
  if (status === "changed") throw new InvoiceDraftContextError();
}

async function requireOwner(trx: Knex.Transaction, context: AuthorizationContext, ownerId: string) {
  if (!ownerId) return null;
  const member = await trx("workspaceMemberships as m").join("users as u", "u.id", "m.userId")
    .where({ "m.workspaceId": context.workspaceId, "m.userId": ownerId })
    .whereNull("u.deletionRequestedAt").first("m.userId");
  if (!member) throw new InvoiceDraftValidationError("Choose a current workspace teammate.");
  return ownerId;
}

function checkedAmounts(values: InvoiceDraftValues) {
  const review = reviewInvoiceDraftAmounts(values);
  if (!review.valid) throw new InvoiceDraftValidationError("Correct the invoice amounts and line items before saving.");
  return review.calculation;
}
function fields(values: InvoiceDraftValues, amounts: ReturnType<typeof checkedAmounts>, ownerId: string | null) {
  return {
    ...values.details, ownerId,
    scope: values.scope, internalNotes: values.internalNotes,
    message: values.terms.message, paymentTerms: values.terms.paymentTerms, termsNote: values.terms.termsNote,
    issueDate: values.terms.issueDate || null, dueDate: values.terms.dueDate || null,
    discountType: values.totals.discount.type,
    discountValue: values.totals.discount.type === "none" ? "0" : values.totals.discount.value,
    taxRateMilliPercent: amounts.taxRateMilliPercent,
    subtotalCents: amounts.items.subtotalCents, discountCents: amounts.discountCents,
    taxCents: amounts.taxCents, totalCents: amounts.totalCents,
  };
}
async function writeItems(trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string,
  values: InvoiceDraftValues, amounts: ReturnType<typeof checkedAmounts>) {
  const ids = [...new Set(values.items.flatMap(item => item.catalog ? [item.catalog.id] : []))];
  if (ids.length && !authorize(context, { permission: "materials.read" }).allowed) throw new AuthorizationAccessError();
  const catalog: { id: string; name: string; unit: string; sku: string }[] = ids.length
    ? await trx("materialCatalog").where({ workspaceId: context.workspaceId, status: "active" })
      .whereNull("archivedAt").whereIn("id", ids).forShare().select("id", "name", "unit", "sku")
    : [];
  if (catalog.length !== ids.length) throw new InvoiceDraftValidationError("A selected material is no longer available. Search the catalog again.");
  const byId = new Map(catalog.map(item => [item.id, item]));
  if (!values.items.length) return;
  await trx("invoice_items").insert(values.items.map((item, position) => {
    const price = parseEstimateDecimal(item.unitPrice, 2, 7);
    const amount = amounts.items.items[position]?.amountCents;
    if (price === null || amount === null || amount === undefined) throw new InvoiceDraftValidationError("Correct the invoice line items before saving.");
    const snapshot = item.catalog ? byId.get(item.catalog.id) : undefined;
    if (item.catalog && !snapshot) throw new InvoiceDraftValidationError("A selected material is no longer available. Search the catalog again.");
    return {
      id: randomUUID(), workspaceId: context.workspaceId, invoiceId, position,
      catalogId: snapshot?.id ?? null, catalogName: snapshot?.name ?? null,
      unit: snapshot?.unit ?? item.unit ?? null, sku: snapshot?.sku ?? null,
      description: item.description, quantity: item.quantity, unitPriceCents: Number(price),
      taxable: item.taxable, included: item.included, amountCents: amount,
    };
  }));
}

function decimal(value: string) {
  return value.replace(/(?:\.0+|(\.\d*?)0+)$/, "$1");
}
export async function valuesForRow(trx: Knex.Transaction, row: InvoiceRow): Promise<InvoiceDraftValues> {
  const items = await trx("invoice_items").where({ workspaceId: row.workspaceId, invoiceId: row.id })
    .orderBy("position").select<ItemRow[]>("description", "quantity", "unitPriceCents", "taxable", "included", "catalogId", "catalogName", "unit", "sku");
  if (items.some(item => item.catalogId && (!item.catalogName || !item.unit || item.sku === null))) {
    throw new InvoiceDraftValidationError("A saved material snapshot is incomplete.");
  }
  return invoiceDraftValuesSchema.parse({
    details: { name: row.name, recipientName: row.recipientName, recipientEmail: row.recipientEmail,
      serviceAddress: row.serviceAddress, ownerId: row.ownerId ?? "" },
    items: items.map(item => ({
      description: item.description, quantity: decimal(item.quantity),
      unitPrice: `${Math.floor(item.unitPriceCents / 100)}.${String(item.unitPriceCents % 100).padStart(2, "0")}`,
      taxable: item.taxable, included: item.included,
      ...(!item.catalogId && item.unit ? { unit: item.unit } : {}),
      ...(item.catalogId && item.catalogName && item.unit
        ? { catalog: { id: item.catalogId, name: item.catalogName, unit: item.unit, sku: item.sku ?? "" } } : {}),
    })),
    totals: { discount: row.discountType === "none" ? { type: "none" } : { type: row.discountType, value: decimal(row.discountValue) },
      taxRate: decimal((row.taxRateMilliPercent / 1000).toFixed(3)) },
    terms: { message: row.message, paymentTerms: row.paymentTerms, termsNote: row.termsNote,
      issueDate: row.issueDate ?? "", dueDate: row.dueDate ?? "" },
    scope: row.scope, internalNotes: row.internalNotes, paymentLink: row.paymentLink,
  });
}
export async function findDraft(trx: Knex.Transaction, workspaceId: string, id: string, lock = false) {
  const query = trx("invoices").where({ workspaceId, id }).whereNotExists(
    trx("invoiceIssuances as issued").select(trx.raw("1"))
      .whereRaw('issued."workspaceId" = invoices."workspaceId" AND issued."invoiceId" = invoices.id'),
  );
  if (lock) query.forUpdate();
  const row = await query.select<InvoiceRow[]>("invoices.*",
    trx.raw(`to_char("issueDate", 'YYYY-MM-DD') AS "issueDate"`),
    trx.raw(`to_char("dueDate", 'YYYY-MM-DD') AS "dueDate"`)).first();
  if (!row) throw new AuthorizationAccessError();
  return row;
}

export async function requireUnissuedInvoice(trx: Knex.Transaction, workspaceId: string, invoiceId: string) {
  if (await trx("invoiceIssuances").where({ workspaceId, invoiceId }).first("invoiceId")) {
    throw new InvoiceDraftConflictError();
  }
}

export async function readInvoiceDraft(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[],
  raw: { workspaceId: string; invoiceId: string }) {
  const { workspaceId, invoiceId } = updateInvoiceDraftSchema.pick({ workspaceId: true, invoiceId: true }).parse(raw);
  assertWorkspace(identity, workspaceId);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    readScope(context);
    const row = await findDraft(trx, workspaceId, invoiceId);
    permit(context, "invoices.read", row.id);
    const contextState = await contextStatus(trx, context, row, false);
    const canEdit = contextState === "ready" && authorize(context, { permission: "invoices.update", resource: resource(context, row.id) }).allowed;
    return { id: row.id, customerId: row.customerId, parentType: row.parentType,
      parentId: row.parentType === "customer" ? row.customerId : row.parentType === "lead" ? row.leadId : row.jobId,
      version: row.version, updatedAt: row.updatedAt.toISOString(), values: await valuesForRow(trx, row),
      canEdit, canDelete: contextState === "ready" && mayDeleteInvoiceDraft(context, row.id), contextState };
  });
}

export async function deleteInvoiceDraft(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = deleteInvoiceDraftSchema.parse(raw);
  assertWorkspace(identity, input.workspaceId);
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireInvoiceRead(context, input.invoiceId);
    if (!mayDeleteInvoiceDraft(context, input.invoiceId)) throw new AuthorizationAccessError();
    const row = await findDraft(trx, context.workspaceId, input.invoiceId, true);
    if (row.version !== input.expectedVersion) throw new InvoiceDraftConflictError("This invoice draft changed. Reload it before deleting.");
    await requireCurrentContext(trx, context, row);
    // Retain the creation key so a delayed retry cannot recreate a deleted draft.
    if (row.createdBy) await trx("invoiceCreationCancellations")
      .insert({ workspaceId: context.workspaceId, actorId: row.createdBy, submissionId: row.submissionId })
      .onConflict(["workspaceId", "actorId", "submissionId"]).ignore();
    await trx("invoices").where({ workspaceId: context.workspaceId, id: row.id }).delete();
    return { id: row.id, deleted: true as const };
  });
}

export async function readInvoiceDraftEditorContext(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[],
  raw: { workspaceId: string; invoiceId: string }) {
  const { workspaceId, invoiceId } = updateInvoiceDraftSchema.pick({ workspaceId: true, invoiceId: true }).parse(raw);
  assertWorkspace(identity, workspaceId);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    readScope(context);
    const row = await findDraft(trx, workspaceId, invoiceId);
    permit(context, "invoices.read", row.id);
    if (await contextStatus(trx, context, row, false) !== "ready") {
      return { workspaceId, invoiceId, parent: null, members: [] };
    }
    const parentId = row.parentType === "customer" ? row.customerId : row.parentType === "lead" ? row.leadId : row.jobId;
    if (!parentId) throw new InvoiceDraftValidationError("The invoice parent is invalid.");
    const { parent, active } = await readDocumentParentInTransaction(trx, context, row.parentType, parentId);
    if (!active || parent.customer?.id !== row.customerId) return { workspaceId, invoiceId, parent: null, members: [] };
    const canEdit = authorize(context, { permission: "invoices.update", resource: resource(context, row.id) }).allowed;
    return { workspaceId, invoiceId, parent, members: canEdit ? await memberOptions(trx, workspaceId) : [] };
  });
}

export async function createInvoiceDraft(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
  options?: { receiptHash: string }) {
  const input = createInvoiceDraftSchema.parse(raw);
  assertWorkspace(identity, input.workspaceId);
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireInvoiceCreation(context, input.parentId);
    if (await hasConversionSubmission(trx, context, input.submissionId)) throw new InvoiceDraftConflictError();
    if (await trx("invoiceCreationCancellations").where({
      workspaceId: context.workspaceId, actorId: context.userId, submissionId: input.submissionId,
    }).first("id")) throw new InvoiceDraftCancelledError();
    const parent = submissionParent(input);
    await requireCurrentContext(trx, context, parent);
    const amounts = checkedAmounts(input.values);
    const hash = options?.receiptHash ?? submissionHash(parent, input.values);
    const prior = await trx("invoices").where({ workspaceId: context.workspaceId, submissionId: input.submissionId })
      .first<{ id: string; createdBy: string | null; submissionHash: string; createdAt: Date }>("id", "createdBy", "submissionHash", "createdAt");
    if (prior) {
      if (prior.createdBy !== context.userId || prior.submissionHash !== hash) throw new InvoiceDraftConflictError();
      await requireUnissuedInvoice(trx, context.workspaceId, prior.id);
      return { id: prior.id, version: 1, updatedAt: prior.createdAt.toISOString() };
    }
    const ownerId = await requireOwner(trx, context, input.values.details.ownerId);
    const id = randomUUID();
    const [saved] = await trx("invoices").insert({
      id, workspaceId: context.workspaceId, ...parent, ...fields(input.values, amounts, ownerId),
      paymentLink: input.values.paymentLink ?? "", submissionId: input.submissionId, submissionHash: hash, createdBy: context.userId,
    }).returning<{ id: string; version: number; updatedAt: Date }[]>(["id", "version", "updatedAt"]);
    await writeItems(trx, context, id, input.values, amounts);
    return { id: saved.id, version: saved.version, updatedAt: saved.updatedAt.toISOString() };
  });
}

export async function resolveInvoiceDraftCreation(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = resolveInvoiceDraftCreationSchema.parse(raw);
  assertWorkspace(identity, input.workspaceId);
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    readScope(context);
    permit(context, "invoices.read", input.parentId);
    if (await hasConversionSubmission(trx, context, input.submissionId)) throw new InvoiceDraftConflictError();
    const prior = await trx("invoices").where({ workspaceId: context.workspaceId, submissionId: input.submissionId })
      .first<{ id: string; createdBy: string | null; submissionHash: string }>("id", "createdBy", "submissionHash");
    if (prior) {
      if (prior.createdBy !== context.userId || prior.submissionHash !== submissionHash(submissionParent(input), input.values)) {
        throw new InvoiceDraftConflictError();
      }
      await requireUnissuedInvoice(trx, context.workspaceId, prior.id);
      return { state: "created" as const, invoiceId: prior.id };
    }
    const cancellation = { workspaceId: context.workspaceId, actorId: context.userId, submissionId: input.submissionId };
    if (!await trx("invoiceCreationCancellations").where(cancellation).first("id")) {
      await trx("invoiceCreationCancellations").insert(cancellation);
    }
    return { state: "cancelled" as const };
  });
}

export async function updateInvoiceDraft(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
  options?: { preserveItems: boolean }) {
  const input = updateInvoiceDraftSchema.parse(raw);
  assertWorkspace(identity, input.workspaceId);
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    readScope(context);
    const row = await findDraft(trx, context.workspaceId, input.invoiceId, true);
    permit(context, "invoices.update", row.id);
    if (row.version !== input.expectedVersion) throw new InvoiceDraftConflictError();
    await requireCurrentContext(trx, context, row);
    const amounts = checkedAmounts(input.values);
    const ownerId = await requireOwner(trx, context, input.values.details.ownerId);
    const [updated] = await trx("invoices").where({ workspaceId: context.workspaceId, id: row.id, version: input.expectedVersion })
      .update({ ...fields(input.values, amounts, ownerId), paymentLink: input.values.paymentLink ?? row.paymentLink,
        version: row.version + 1, updatedAt: trx.fn.now() })
      .returning<{ id: string; version: number; updatedAt: Date }[]>(["id", "version", "updatedAt"]);
    if (!updated) throw new InvoiceDraftConflictError();
    if (!options?.preserveItems) {
      await trx("invoice_items").where({ workspaceId: context.workspaceId, invoiceId: row.id }).delete();
      await writeItems(trx, context, row.id, input.values, amounts);
    }
    return { id: updated.id, version: updated.version, updatedAt: updated.updatedAt.toISOString() };
  });
}

function patchInvoiceValues(values: InvoiceDraftValues, fields: AIInvoiceDraftFields): InvoiceDraftValues {
  return {
    ...values,
    details: { ...values.details, ...fields.details },
    terms: { ...values.terms, ...fields.terms },
    items: fields.items ?? values.items,
    scope: fields.scope ?? values.scope,
  };
}

export function readAIInvoiceDraft(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { invoiceId } = aiInvoiceDraftInputs.get_invoice_draft.parse(raw);
  if (authority.grants['invoices.read'] !== 'workspace' || authority.grants['invoices.draft.detail'] !== 'workspace')
    throw new AuthorizationAccessError();
  return withCurrentWorkspaceRead(db, { workspaceId: authority.workspace, userId: authority.sub }, enabled, async (trx, context) => {
    readScope(context);
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const row = await findDraft(trx, context.workspaceId, invoiceId);
    permit(context, "invoices.read", row.id);
    const { details, items, terms, scope } = await valuesForRow(trx, row);
    return {
      id: row.id, version: row.version, name: details.name, recipientName: details.recipientName,
      recipientEmail: details.recipientEmail, serviceAddress: details.serviceAddress, scope, terms,
      totalCents: row.totalCents === null ? null : Number(row.totalCents),
      items: items.map(({ catalog, ...item }) => ({ ...item, unit: catalog?.unit ?? item.unit })),
    };
  });
}

function requireSignedInvoiceWrite(authority: AIReadAuthority, permission: 'invoices.create' | 'invoices.update') {
  if (authority.grants['invoices.read'] !== 'workspace' || authority.grants[permission] !== 'workspace' ||
      authority.grants['customers.read'] !== 'workspace') throw new AuthorizationAccessError();
}

export function createAIInvoiceDraft(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const input = aiInvoiceDraftInputs.create_invoice_draft.parse(raw);
  requireSignedInvoiceWrite(authority, 'invoices.create');
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const customer = await trx("customers").where("workspaceId", context.workspaceId).whereNull("archivedAt")
      .whereRaw('?? = ?::bigint', ['customerNumber', input.customerNumber.slice(3)]).first<{ id: string }>("id");
    if (!customer) throw new AuthorizationAccessError();
    requireInvoiceCreation(context, customer.id);
    if (await trx("invoiceDraftUpdateReceipts").where({ workspaceId: context.workspaceId, submissionId: input.submissionId }).first("submissionId"))
      throw new InvoiceDraftConflictError();
    const { parent } = await readDocumentParentInTransaction(trx, context, "customer", customer.id);
    const values = patchInvoiceValues(initialInvoiceDraftValues(parent, context.userId), input.fields);
    return createInvoiceDraft(trx, identity, enabled, {
      workspaceId: context.workspaceId, customerId: customer.id, parentId: customer.id,
      parentType: "customer", submissionId: input.submissionId, values,
    }, { receiptHash: hashInput({ ...input, customerId: customer.id }) });
  });
}

export function updateAIInvoiceDraft(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const input = aiInvoiceDraftInputs.update_invoice_draft.parse(raw);
  requireSignedInvoiceWrite(authority, 'invoices.update');
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    readScope(context);
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const row = await findDraft(trx, context.workspaceId, input.invoiceId, true);
    permit(context, "invoices.update", row.id);
    await requireCurrentContext(trx, context, row);
    if (row.parentType === 'lead' && (!authority.grants['leads.read'] ||
      (authority.grants['leads.read'] === 'assigned' && !await trx('leads')
        .where({ workspaceId: context.workspaceId, id: row.leadId, ownerId: context.userId }).first('id'))))
      throw new AuthorizationAccessError();
    if (row.parentType === 'job') {
      if (!authority.grants['jobs.read']) throw new AuthorizationAccessError();
      const { query } = scopedJobQuery(trx, context, authority.grants['jobs.read'] === 'assigned');
      if (!await query.where('j.id', row.jobId).first('j.id')) throw new AuthorizationAccessError();
    }
    const inputHash = hashInput(input);
    const key = { workspaceId: context.workspaceId, submissionId: input.submissionId };
    const prior = await trx("invoiceDraftUpdateReceipts").where(key).first();
    if (prior) {
      if (prior.actorId !== context.userId || prior.invoiceId !== row.id || prior.inputHash !== inputHash)
        throw new InvoiceDraftConflictError();
      return { id: row.id, version: Number(prior.version), updatedAt: (prior.updatedAt as Date).toISOString() };
    }
    if (await trx("invoices").where(key).first("id") || await hasConversionSubmission(trx, context, input.submissionId))
      throw new InvoiceDraftConflictError();
    if (row.version !== input.expectedVersion) throw new InvoiceDraftConflictError();
    const values = patchInvoiceValues(await valuesForRow(trx, row), input.fields);
    const result = await updateInvoiceDraft(trx, identity, enabled, {
      workspaceId: context.workspaceId, invoiceId: row.id, expectedVersion: input.expectedVersion, values,
    }, { preserveItems: input.fields.items === undefined });
    await trx("invoiceDraftUpdateReceipts").insert({
      ...key, actorId: context.userId, invoiceId: row.id, inputHash, version: result.version, updatedAt: result.updatedAt,
    });
    return result;
  });
}
