import { squareEstimateDepositUnresolved } from "../integrations/square-checkout-store";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Knex } from "knex";
import {
  aiInvoiceDraftInputs,
  invoiceConversionCommandSchema, invoiceConversionReviewQuerySchema, invoiceConversionReviewSchema,
  invoiceConversionSearchQuerySchema, invoiceConversionSearchResultsSchema,
  invoiceDraftValuesSchema, type AuthorizationContext, type EstimateFrozenSnapshot,
  type AIReadAuthority, type InvoiceAgreedPricing, type InvoiceConversionCommand, type PermissionId,
} from "@salesmora/contracts";
import { authorize, resolveAuthorizedCollectionScope, reviewInvoiceDraftAmounts } from "@salesmora/domain";
import {
  AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead, withWorkspaceAuthorization, type WorkspaceIdentity,
} from "../authorization/store";
import { loadEstimateLifecycleContext, readDocumentParentInTransaction } from "../estimates/drafts";
import { estimateParentId } from "../estimates/parent-context";
import { readableParents, scopedEstimateQuery } from "../estimates/read";
import { verifiedEstimateFrozenSnapshot } from "../estimates/sharing-paper";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";
import {
  createInvoiceDraft, InvoiceDraftCancelledError, InvoiceDraftConflictError,
  InvoiceDraftContextError, InvoiceDraftValidationError, requireInvoiceCreation, requireInvoiceRead, requireUnissuedInvoice,
} from "./drafts";
import { acceptedInvoiceChangeOrders } from "./change-order-coverage";

type Receipt = {
  actorId: string | null;
  inputHash: string;
  outcome: "created" | "duplicate" | "cancelled";
  invoiceId: string | null;
};

export class InvoiceConversionConflictError extends InvoiceDraftConflictError {
  constructor() {
    super();
    this.message = "The conversion or reviewed estimate changed. Reload before confirming.";
  }
}

function requireRead(context: AuthorizationContext) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!scope.allowed || scope.scope !== "workspace" ||
      !authorize(context, { permission: "invoices.read", resource: {
        kind: "invoice", id: context.workspaceId, workspaceId: context.workspaceId,
      } }).allowed) throw new AuthorizationAccessError();
}

function requestHash(input: InvoiceConversionCommand) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

async function receiptResult(trx: Knex.Transaction, context: AuthorizationContext, receipt: Receipt, hash: string) {
  if (receipt.actorId !== context.userId || receipt.inputHash !== hash) throw new InvoiceConversionConflictError();
  if (receipt.outcome !== "created") return { state: receipt.outcome };
  if (!receipt.invoiceId || !await trx("invoices").where({
    workspaceId: context.workspaceId, id: receipt.invoiceId,
  }).first("id")) {
    throw new InvoiceDraftValidationError("The converted invoice is no longer available.");
  }
  await requireUnissuedInvoice(trx, context.workspaceId, receipt.invoiceId);
  return { state: "created" as const, invoiceId: receipt.invoiceId };
}

async function priorReceipt(trx: Knex.Transaction, context: AuthorizationContext, input: InvoiceConversionCommand) {
  return trx("invoiceConversionReceipts").where({
    workspaceId: context.workspaceId, submissionId: input.submissionId, actorId: context.userId,
  }).first<Receipt>("actorId", "inputHash", "outcome", "invoiceId");
}

async function rejectOrdinarySubmission(trx: Knex.Transaction, context: AuthorizationContext, submissionId: string) {
  if (await trx("invoices").where({ workspaceId: context.workspaceId, submissionId }).first("id") ||
      await trx("invoiceConversionReceipts").where({ workspaceId: context.workspaceId, submissionId })
        .whereNot("outcome", "cancelled").first("id")) {
    throw new InvoiceConversionConflictError();
  }
}

function snapshotValues(snapshot: EstimateFrozenSnapshot, accepted?: { agreedPricing: InvoiceAgreedPricing; totals: { agreedTotalCents: number } }) {
  const paper = snapshot.content;
  const raw = {
    details: { name: paper.name, recipientName: paper.recipientName, recipientEmail: paper.recipientEmail,
      serviceAddress: paper.serviceAddress, ownerId: "" },
    items: accepted?.agreedPricing.items ?? paper.items,
    totals: accepted?.agreedPricing.totals ?? { discount: paper.discount, taxRate: paper.taxRate },
    terms: { message: paper.message, paymentTerms: paper.paymentTerms, termsNote: paper.termsNote,
      issueDate: "", dueDate: "" },
    scope: paper.scope, internalNotes: "", paymentLink: "",
  };
  const parsed = invoiceDraftValuesSchema.safeParse(raw);
  if (!parsed.success || !isDeepStrictEqual(parsed.data, raw)) {
    throw new InvoiceDraftValidationError("The accepted estimate cannot be copied to an invoice Draft.");
  }
  const amounts = reviewInvoiceDraftAmounts(parsed.data);
  const calculated = amounts.calculation;
  if (accepted ? !amounts.valid || calculated.totalCents !== accepted.totals.agreedTotalCents
    : !amounts.valid || calculated.items.subtotalCents !== snapshot.amounts.subtotalCents ||
      calculated.discountCents !== snapshot.amounts.discountCents || calculated.taxCents !== snapshot.amounts.taxCents ||
      calculated.totalCents !== snapshot.amounts.totalCents ||
      calculated.items.items.some((item, index) => item.amountCents !== snapshot.amounts.lineAmountsCents[index])) {
    throw new InvoiceDraftValidationError("The accepted estimate amounts cannot be copied to an invoice Draft.");
  }
  return parsed.data;
}

async function loadReview(trx: Knex.Transaction, context: AuthorizationContext, estimateId: string, lock: boolean) {
  requireInvoiceCreation(context, estimateId);
  const customerScope = resolveAuthorizedCollectionScope(context, "customers.read");
  if (!customerScope.allowed || customerScope.scope !== "workspace") throw new AuthorizationAccessError();
  const { row, status } = await loadEstimateLifecycleContext(trx, context, estimateId, lock);
  if (status !== "accepted" || row.archivedAt) {
    throw new InvoiceDraftValidationError("Only an active Accepted estimate can be converted.");
  }
  if (await squareEstimateDepositUnresolved(trx, context.workspaceId, estimateId)) {
    throw new InvoiceDraftValidationError("This estimate cannot be converted while its Square deposit checkout is queued or publication has started.");
  }
  const frozen = await trx("estimate_snapshots").where({ workspaceId: context.workspaceId, estimateId: row.id })
    .first<{ id: string; content: unknown; contentHash: string }>("id", "content", "contentHash");
  const snapshot = frozen && verifiedEstimateFrozenSnapshot(frozen.content, frozen.contentHash);
  if (!frozen || !snapshot || snapshot.content.number !== `EST-${String(row.estimateNumber).padStart(4, "0")}` ||
      snapshot.content.revision !== row.revision) {
    throw new InvoiceDraftValidationError("The accepted estimate snapshot is unavailable.");
  }
  const decision = await trx("estimate_decisions").where({ workspaceId: context.workspaceId, estimateId: row.id })
    .orderBy("estimateVersion", "desc").first();
  if (!decision || decision.outcome !== "accepted" || decision.estimateVersion !== row.version ||
      decision.snapshotId !== frozen.id || Number(decision.snapshotTotalCents) !== snapshot.amounts.totalCents ||
      row.acceptedTotalCents === null || Number(row.acceptedTotalCents) !== snapshot.amounts.totalCents) {
    throw new InvoiceConversionConflictError();
  }

  const parentId = estimateParentId(row);
  const table = row.parentType === "customer" ? "customers" : row.parentType === "lead" ? "leads" : "jobs";
  const query = trx(table).where({ workspaceId: context.workspaceId, id: parentId });
  if (lock) query.forShare();
  const parentRow = await query.first<{ version: number; customerId?: string | null }>("version",
    ...(row.parentType === "customer" ? [] : ["customerId"]));
  if (!parentRow) throw new InvoiceDraftContextError();
  const { parent, active } = await readDocumentParentInTransaction(trx, context, row.parentType, parentId);
  const customerId = row.parentType === "customer" ? parentId : parentRow.customerId;
  if (!active || !customerId || parent.customer?.id !== customerId) throw new InvoiceDraftContextError();
  const customerQuery = trx("customers").where({ workspaceId: context.workspaceId, id: customerId });
  if (lock) customerQuery.forShare();
  const customer = await customerQuery.first<{ id: string; name: string; version: number; archivedAt: Date | null }>(
    "id", "name", "version", "archivedAt",
  );
  if (!customer || customer.archivedAt) throw new InvoiceDraftContextError();
  const review = invoiceConversionReviewSchema.parse({
    workspaceId: context.workspaceId, estimateId: row.id, number: snapshot.content.number,
    revision: row.revision, name: snapshot.content.name, totalCents: snapshot.amounts.totalCents,
    expectedVersion: row.version, snapshotHash: frozen.contentHash,
    customer: { id: customer.id, name: customer.name }, expectedCustomerVersion: customer.version,
    parentType: row.parentType, parentId, expectedParentVersion: parentRow.version,
    customerAssociationUnverified: row.customerId !== customer.id,
  });
  return { review, snapshot, estimateNumber: row.estimateNumber };
}

async function readExistingConversion(trx: Knex.Transaction, context: AuthorizationContext, estimateNumber: number) {
  const conversion = await trx("invoiceEstimateConversions as conversion")
    .leftJoin("invoiceIssuances as issued", function () {
      this.on("issued.workspaceId", "conversion.workspaceId").andOn("issued.invoiceId", "conversion.invoiceId");
    })
    .where({ "conversion.workspaceId": context.workspaceId, "conversion.estimateNumber": estimateNumber })
    .first<{ invoiceId: string | null; issuedNumber: number | null }>("conversion.invoiceId", "issued.number as issuedNumber");
  if (!conversion) return undefined;
  if (!conversion.invoiceId) return { state: "unavailable" as const };
  requireInvoiceRead(context, conversion.invoiceId);
  return { state: conversion.issuedNumber === null ? "draft" as const : "issued" as const, invoiceId: conversion.invoiceId };
}

export async function readInvoiceConversionReview(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
  options?: { includeExistingInvoice: boolean },
) {
  const input = invoiceConversionReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const { review, estimateNumber } = await loadReview(trx, context, input.estimateId, false);
    // The staff picker needs a navigation target. Proposal snapshots keep their original binding.
    const existingInvoice = options?.includeExistingInvoice ? await readExistingConversion(trx, context, estimateNumber) : undefined;
    const accepted = await acceptedInvoiceChangeOrders(trx, context, {
      estimateId: review.estimateId, estimateNumber, estimateRevision: review.revision, snapshotHash: review.snapshotHash,
    }, review.customer.id);
    return invoiceConversionReviewSchema.parse({ ...review, ...(existingInvoice && { existingInvoice }),
      ...(accepted && { changeOrders: { kind: "conversion", ...accepted.totals, orders: accepted.orders } }),
    });
  });
}

export function openAIInvoiceConversion(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { estimateId } = aiInvoiceDraftInputs.open_invoice_conversion.parse(raw);
  const signedRead = authority.grants['estimates.read'];
  const signedHandoff = authority.grants['invoices.conversion.handoff'];
  if (authority.grants['invoices.read'] !== 'workspace' || authority.grants['customers.read'] !== 'workspace' ||
      !signedRead || !signedHandoff) throw new AuthorizationAccessError();
  return withCurrentWorkspaceRead(db, { workspaceId: authority.workspace, userId: authority.sub }, enabled, async (trx, context) => {
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const current = resolveAuthorizedCollectionScope(context, "estimates.read");
    if (!current.allowed || (current.scope !== "workspace" && current.scope !== "assigned_job"))
      throw new AuthorizationAccessError();
    const scope = signedRead === "assigned_job" || signedHandoff === "assigned_job" ? "assigned_job" : current.scope;
    if (scope === "assigned_job" && !resolveAuthorizedCollectionScope(context, "jobs.read").allowed)
      throw new AuthorizationAccessError();
    const estimate = await scopedEstimateQuery(trx, context, scope).where("e.id", estimateId).first("e.id");
    if (!estimate) throw new AuthorizationAccessError();
    const { review, estimateNumber } = await loadReview(trx, context, estimateId, false);
    if (await trx("invoiceEstimateConversions").where({ workspaceId: context.workspaceId, estimateNumber }).first("estimateNumber"))
      throw new InvoiceConversionConflictError();
    return {
      id: estimateId, number: review.number, revision: review.revision, version: review.expectedVersion,
      name: review.name, totalCents: review.totalCents, customerName: review.customer.name,
      customerAssociationUnverified: review.customerAssociationUnverified,
      nextStep: "In SalesMora, select the estimate to review and confirm creation of an unissued invoice draft.",
    };
  });
}

export async function searchInvoiceConversionEstimates(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceConversionSearchQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    requireInvoiceCreation(context, context.workspaceId);
    const customerScope = resolveAuthorizedCollectionScope(context, "customers.read");
    const estimateScope = resolveAuthorizedCollectionScope(context, "estimates.read");
    if (!customerScope.allowed || customerScope.scope !== "workspace" || !estimateScope.allowed ||
        !["workspace", "assigned_job"].includes(estimateScope.scope)) throw new AuthorizationAccessError();
    const query = scopedEstimateQuery(trx, context, estimateScope.scope === "workspace" ? "workspace" : "assigned_job")
      .where("e.status", "accepted").whereNull("e.archivedAt").whereNotNull("c.id").whereNull("c.archivedAt")
      .andWhere(visible => visible.where("e.parentType", "customer")
        .orWhere(parent => parent.where("e.parentType", "lead").whereNull("l.archivedAt")
          .whereIn("e.leadId", readableParents(trx, context, "lead").select("p.id")))
        .orWhere(parent => parent.where("e.parentType", "job")
          .whereIn("e.jobId", readableParents(trx, context, "job").select("p.id"))));
    if (input.customerId) query.where("c.id", input.customerId);
    const term = input.q.toLocaleLowerCase("en-US");
    if (term) query.andWhere(search => search.whereRaw("position(? in lower(e.name)) > 0", [term])
      .orWhereRaw(`position(? in lower('EST-' || lpad(e."estimateNumber"::text, 4, '0'))) > 0`, [term])
      .orWhereRaw("position(? in lower(c.name)) > 0", [term]));
    const candidates = await query.select("e.id", "c.email", "c.location", "c.id as customerId")
      .orderBy("e.estimateNumber", "desc").orderBy("e.revision", "desc").orderBy("e.id").limit(50);
    const results = [];
    for (const candidate of candidates) {
      const { review } = await loadReview(trx, context, candidate.id, false);
      if (review.customer.id !== candidate.customerId) throw new InvoiceDraftContextError();
      results.push({ kind: "estimate", id: review.estimateId, number: review.number, name: review.name,
        status: "accepted", revision: review.revision, totalCents: review.totalCents,
        customer: { ...review.customer, email: candidate.email, serviceAddress: candidate.location } });
    }
    return invoiceConversionSearchResultsSchema.parse(results);
  });
}

export async function convertEstimateToInvoiceDraft(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceConversionCommandSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireInvoiceCreation(context, input.estimateId);
    const hash = requestHash(input);
    const prior = await priorReceipt(trx, context, input);
    if (prior) return receiptResult(trx, context, prior, hash);
    await rejectOrdinarySubmission(trx, context, input.submissionId);
    if (await trx("invoiceCreationCancellations").where({
      workspaceId: context.workspaceId, actorId: context.userId, submissionId: input.submissionId,
    }).first("id")) throw new InvoiceDraftCancelledError();
    const loaded = await loadReview(trx, context, input.estimateId, true);
    const review = loaded.review;
    if (review.expectedVersion !== input.expectedVersion || review.snapshotHash !== input.snapshotHash ||
        review.customer.id !== input.customerId || review.expectedCustomerVersion !== input.expectedCustomerVersion ||
        review.parentType !== input.parentType || review.parentId !== input.parentId ||
        review.expectedParentVersion !== input.expectedParentVersion) throw new InvoiceConversionConflictError();
    const receipt = { workspaceId: context.workspaceId, submissionId: input.submissionId,
      actorId: context.userId, inputHash: hash };
    if (await trx("invoiceEstimateConversions").where({
      workspaceId: context.workspaceId, estimateNumber: loaded.estimateNumber,
    }).first("estimateNumber")) {
      await trx("invoiceConversionReceipts").insert({ ...receipt, outcome: "duplicate" });
      return { state: "duplicate" as const };
    }
    const accepted = await acceptedInvoiceChangeOrders(trx, context, {
      estimateId: review.estimateId, estimateNumber: loaded.estimateNumber, estimateRevision: review.revision, snapshotHash: review.snapshotHash,
    }, review.customer.id);
    const saved = await createInvoiceDraft(trx, identity, enabled, {
      workspaceId: context.workspaceId, submissionId: input.submissionId, customerId: input.customerId,
      parentType: input.parentType, parentId: input.parentId, values: snapshotValues(loaded.snapshot, accepted ?? undefined),
    });
    await trx("invoiceEstimateConversions").insert({
      workspaceId: context.workspaceId, estimateNumber: loaded.estimateNumber,
      estimateId: input.estimateId, estimateRevision: review.revision, estimateVersion: review.expectedVersion,
      snapshotHash: review.snapshotHash, invoiceId: saved.id,
    });
    await trx("invoiceConversionReceipts").insert({ ...receipt, outcome: "created", invoiceId: saved.id });
    return { state: "created" as const, invoiceId: saved.id };
  });
}

export async function resolveInvoiceConversion(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceConversionCommandSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireRead(context);
    const hash = requestHash(input);
    const prior = await priorReceipt(trx, context, input);
    if (prior) return receiptResult(trx, context, prior, hash);
    await rejectOrdinarySubmission(trx, context, input.submissionId);
    await trx("invoiceConversionReceipts").insert({
      workspaceId: context.workspaceId, submissionId: input.submissionId, actorId: context.userId,
      inputHash: hash, outcome: "cancelled",
    });
    return { state: "cancelled" as const };
  });
}
