import { squareCheckoutLocation, squareCheckouts } from '../integrations/square-checkout-store';
import { createHash } from "node:crypto";
import type { Knex } from "knex";
import {
  invoiceIssuanceContentSchema, invoiceIssuanceReviewLogoQuerySchema, invoiceIssuanceReviewPaperSchema, invoiceIssuanceReviewQuerySchema,
  invoiceIssuanceReviewSchema, invoiceIssuedSnapshotSchema, invoiceIssuedStaffReadSchema,
  invoiceIssuanceResultSchema, invoiceStaffIssuanceReviewSchema, issueInvoiceSchema,
  invoiceDraftPaperContentSchema, invoicePreviewLogoQuerySchema, invoicePreviewReadSchema,
  type AuthorizationContext, type InvoiceDraftValues, type InvoiceIssuanceReviewPaper, type InvoiceIssuedSnapshot, type PermissionId,
} from "@salesmora/contracts";
import {
  invoiceIssuanceAmounts, invoiceIssuanceIssues, validInvoiceIssuedSnapshot,
} from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { editorDefaults, memberOptions } from "../estimates/drafts";
import { decryptFile, deserializeDekEnvelope, deserializeFileCiphertext } from "../files/encryption";
import type { StorageAdapter } from "../files/storage-adapter";
import { findDraft, InvoiceDraftConflictError, InvoiceDraftValidationError, mayIssueInvoice, requireCurrentContext, requireInvoiceRead, valuesForRow } from "./drafts";
import { readInvoiceAcceptedChangeOrders, requireInvoiceChangeOrderCoverage } from "./change-order-coverage";

type IssuanceRow = {
  workspaceId: string; invoiceId: string; number: number; draftVersion: number; snapshot: unknown;
  snapshotHash: string; reviewHash: string; requestHash: string; submissionId: string; actorId: string | null; issuedAt: Date;
};

export class InvoiceIssuanceConflictError extends InvoiceDraftConflictError {
  constructor() {
    super();
    this.message = "The invoice or reviewed paper changed. Reload before issuing.";
  }
}
export class InvoiceIssuanceCancelledError extends Error {
  constructor() { super("This issuance request was cancelled. Reload and review the invoice before trying again."); }
}

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function workspaceClock(trx: Knex.Transaction, workspaceId: string) {
  const { rows } = await trx.raw<{ rows: { issuedAt: Date; today: string }[] }>(`
    SELECT t.instant AS "issuedAt", to_char(t.instant AT TIME ZONE w.timezone, 'YYYY-MM-DD') AS today
    FROM workspaces w CROSS JOIN (SELECT clock_timestamp() AS instant) t WHERE w.id = ?
  `, [workspaceId]);
  if (!rows[0]) throw new AuthorizationAccessError();
  return rows[0];
}

async function logoFile(trx: Knex.Transaction, workspaceId: string, path: string, lock: boolean) {
  const query = trx("files").where({
    workspaceId, id: path.split("/").at(-1), entityType: "estimate-business-profile-logo",
    entityId: workspaceId, status: "ready", mimeType: "image/webp", categoryTag: "saved",
  }).whereNull("deletedAt");
  if (lock) query.forShare();
  return query.first<{ storageKey: string; encryptedDekB64: string }>("storageKey", "encryptedDekB64");
}

async function draftPaperContent(trx: Knex.Transaction, workspaceId: string, values: InvoiceDraftValues) {
  await trx("workspaceEstimateSettings").where({ workspaceId }).forShare().first("workspaceId");
  const defaults = await editorDefaults(trx, workspaceId);
  const members = await memberOptions(trx, workspaceId);
  const parsed = invoiceDraftPaperContentSchema.safeParse({
    name: values.details.name, business: defaults.paperBusiness,
    recipientName: values.details.recipientName, recipientEmail: values.details.recipientEmail,
    serviceAddress: values.details.serviceAddress, issueDate: values.terms.issueDate, dueDate: values.terms.dueDate,
    preparedBy: members.find(member => member.id === values.details.ownerId)?.name ?? "",
    scope: values.scope, message: values.terms.message, paymentTerms: values.terms.paymentTerms,
    termsNote: values.terms.termsNote, items: values.items.map(item => ({
      description: item.description, quantity: item.quantity, unitPrice: item.unitPrice,
      taxable: item.taxable, included: item.included, unit: item.catalog?.unit ?? item.unit ?? "",
    })),
    discount: values.totals.discount, taxRate: values.totals.taxRate, paymentLink: values.paymentLink ?? "",
  });
  if (!parsed.success) throw new InvoiceDraftValidationError("The saved invoice or business settings are invalid.");
  return parsed.data;
}

async function loadReview(trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string, lock: boolean) {
  requireInvoiceRead(context, invoiceId);
  const row = await findDraft(trx, context.workspaceId, invoiceId, lock);
  await requireCurrentContext(trx, context, row);
  const values = await valuesForRow(trx, row);
  const savedPaper = await draftPaperContent(trx, context.workspaceId, values);
  const clock = await workspaceClock(trx, context.workspaceId);
  const dueDate = values.terms.dueDate;
  const parsed = invoiceIssuanceContentSchema.safeParse({ ...savedPaper, issueDate: clock.today, dueDate: dueDate || clock.today });
  if (!parsed.success) throw new InvoiceDraftValidationError("The saved invoice or business settings are invalid.");
  const content = parsed.data;
  const issues = invoiceIssuanceIssues(content);
  if (!dueDate) issues.unshift("Choose a due date.");
  if (content.business.logoPath && !await logoFile(trx, context.workspaceId, content.business.logoPath, lock)) {
    issues.push("The business logo is unavailable. Update it in Settings.");
  }
  const amounts = invoiceIssuanceAmounts(content);
  const paper: InvoiceIssuanceReviewPaper | null = amounts && !issues.length
    ? invoiceIssuanceReviewPaperSchema.parse({ formatVersion: 1, content, amounts }) : null;
  return {
    review: invoiceIssuanceReviewSchema.parse({
      workspaceId: context.workspaceId, invoiceId, version: row.version, issueDate: clock.today, dueDate,
      canIssue: mayIssueInvoice(context, invoiceId), issues, paper, reviewHash: paper ? hash(paper) : null,
    }), clock,
  };
}

export function verifyInvoiceIssuedSnapshot(
  value: unknown, number: number, snapshotHash: string,
): InvoiceIssuedSnapshot {
  const snapshot = validInvoiceIssuedSnapshot(value);
  if (!snapshot || hash(invoiceIssuedSnapshotSchema.parse(snapshot)) !== snapshotHash ||
      snapshot.content.number !== `INV-${String(number).padStart(4, "0")}`) {
    throw new InvoiceDraftValidationError("The issued invoice snapshot is unavailable or invalid.");
  }
  return snapshot;
}

function checkedSnapshot(row: IssuanceRow): InvoiceIssuedSnapshot {
  return verifyInvoiceIssuedSnapshot(row.snapshot, row.number, row.snapshotHash);
}

export async function readInvoiceIssuanceReview(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, (trx, context) =>
    readInvoiceIssuanceReviewInTransaction(trx, context, input.invoiceId));
}

export async function readInvoiceIssuanceReviewInTransaction(
  trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string,
) {
  const { review: baseReview } = await loadReview(trx, context, invoiceId, false);
  const checkout = baseReview.canIssue ? await squareCheckoutLocation(trx, context.workspaceId, baseReview.paper) : undefined;
  const review = checkout ? { ...baseReview, squareCheckoutRevision: checkout.revision } : baseReview;
  if (!review.paper?.content.business.logoPath) return invoiceStaffIssuanceReviewSchema.parse(review);
  const business = { ...review.paper.content.business,
    logoPath: `/api/invoices/${invoiceId}/review-logo?version=${review.version}&reviewHash=${review.reviewHash}` };
  // The hash binds the unprojected saved logo reference, not this staff-only URL.
  return invoiceStaffIssuanceReviewSchema.parse({
    ...review, paper: { ...review.paper, content: { ...review.paper.content, business } },
  });
}

export async function readInvoiceIssuanceReviewLogo(
  db: Knex, storage: StorageAdapter, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceIssuanceReviewLogoQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const { review } = await loadReview(trx, context, input.invoiceId, false);
    if (review.version !== input.version || review.reviewHash !== input.reviewHash) throw new InvoiceIssuanceConflictError();
    const path = review.paper?.content.business.logoPath;
    const file = path && await logoFile(trx, context.workspaceId, path, false);
    if (!file) throw new InvoiceDraftValidationError("The reviewed invoice logo is unavailable.");
    const encrypted = await storage.get(file.storageKey);
    return decryptFile({
      ...deserializeDekEnvelope(Buffer.from(file.encryptedDekB64, "base64")),
      ...deserializeFileCiphertext(encrypted),
    }).plaintext;
  });
}

export async function issueInvoice(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = issueInvoiceSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireInvoiceRead(context, input.invoiceId);
    if (!mayIssueInvoice(context, input.invoiceId)) throw new AuthorizationAccessError();
    const requestHash = hash(input);
    const previous = await trx<IssuanceRow>("invoiceIssuances").where({
      workspaceId: context.workspaceId, actorId: context.userId, submissionId: input.submissionId,
    }).first();
    if (previous) {
      if (previous.requestHash !== requestHash || previous.invoiceId !== input.invoiceId) throw new InvoiceIssuanceConflictError();
      const snapshot = checkedSnapshot(previous);
      return invoiceIssuanceResultSchema.parse({ invoiceId: previous.invoiceId, number: snapshot.content.number,
        snapshotHash: previous.snapshotHash, issuedAt: previous.issuedAt.toISOString() });
    }
    const cancellation = await trx("invoiceIssuanceCancellations").where({
      workspaceId: context.workspaceId, actorId: context.userId, submissionId: input.submissionId,
    }).first<{ requestHash: string }>("requestHash");
    if (cancellation) {
      if (cancellation.requestHash !== requestHash) throw new InvoiceIssuanceConflictError();
      throw new InvoiceIssuanceCancelledError();
    }
    if (await trx("invoiceIssuances").where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId }).first("invoiceId")) {
      throw new InvoiceIssuanceConflictError();
    }
    const acceptedChanges = await readInvoiceAcceptedChangeOrders(trx, context, input.invoiceId, true);
    const { review, clock } = await loadReview(trx, context, input.invoiceId, true);
    if (review.version !== input.expectedVersion || review.reviewHash !== input.reviewHash) {
      throw new InvoiceIssuanceConflictError();
    }
    if (!review.paper || review.issues.length) throw new InvoiceDraftValidationError(review.issues.join(" ") || "The invoice is incomplete.");
    const coverageId = await requireInvoiceChangeOrderCoverage(trx, context.workspaceId, input.invoiceId, review.version,
      acceptedChanges, input.coverageConfirmationId);
    const checkout = input.squareCheckout ? await squareCheckoutLocation(trx, context.workspaceId, review.paper) : undefined;
    if (input.squareCheckout && checkout?.revision !== input.squareCheckout) throw new InvoiceIssuanceConflictError();
    const [counter] = await trx("workspaceInvoiceCounters").insert({ workspaceId: context.workspaceId, lastNumber: 1 })
      .onConflict("workspaceId").merge({ lastNumber: trx.raw('?? + 1', ['workspaceInvoiceCounters.lastNumber']) })
      .returning<{ lastNumber: number }[]>("lastNumber");
    const number = counter.lastNumber;
    const content = { ...review.paper.content };
    if (checkout) delete content.paymentLink;
    else if (input.paymentLink !== undefined) content.paymentLink = input.paymentLink;
    const snapshot = invoiceIssuedSnapshotSchema.parse({
      ...review.paper, content: { ...content, number: `INV-${String(number).padStart(4, "0")}` },
    });
    if (!validInvoiceIssuedSnapshot(snapshot)) throw new InvoiceDraftValidationError("The issued invoice snapshot is invalid.");
    const snapshotHash = hash(snapshot);
    await trx("invoiceIssuances").insert({
      workspaceId: context.workspaceId, invoiceId: input.invoiceId, number, draftVersion: review.version,
      snapshot: JSON.stringify(snapshot), snapshotHash, reviewHash: input.reviewHash, requestHash,
      submissionId: input.submissionId, actorId: context.userId, issuedAt: clock.issuedAt,
    });
    if (coverageId) await trx("invoice_issued_change_order_coverage").insert({
      workspaceId: context.workspaceId, invoiceId: input.invoiceId, coverageId,
    });
    if (checkout) await trx(squareCheckouts).insert({
      workspaceId: context.workspaceId, invoiceId: input.invoiceId, snapshotHash,
      connectionRevision: checkout.revision, merchantId: checkout.merchantId, locationId: checkout.locationId,
    });
    return invoiceIssuanceResultSchema.parse({
      invoiceId: input.invoiceId, number: snapshot.content.number, snapshotHash, issuedAt: clock.issuedAt.toISOString(),
    });
  });
}

export async function resolveInvoiceIssuance(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = issueInvoiceSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireInvoiceRead(context, input.invoiceId);
    const requestHash = hash(input);
    const receipt = await trx<IssuanceRow>("invoiceIssuances").where({
      workspaceId: context.workspaceId, actorId: context.userId, submissionId: input.submissionId,
    }).first();
    if (receipt) {
      if (receipt.requestHash !== requestHash || receipt.invoiceId !== input.invoiceId) throw new InvoiceIssuanceConflictError();
      const snapshot = checkedSnapshot(receipt);
      return { state: "issued" as const, result: invoiceIssuanceResultSchema.parse({
        invoiceId: receipt.invoiceId, number: snapshot.content.number,
        snapshotHash: receipt.snapshotHash, issuedAt: receipt.issuedAt.toISOString(),
      }) };
    }
    const selector = { workspaceId: context.workspaceId, actorId: context.userId, submissionId: input.submissionId };
    const prior = await trx("invoiceIssuanceCancellations").where(selector).first<{ requestHash: string }>("requestHash");
    if (prior && prior.requestHash !== requestHash) throw new InvoiceIssuanceConflictError();
    if (!prior) await trx("invoiceIssuanceCancellations").insert({ ...selector, requestHash });
    return { state: "cancelled" as const };
  });
}

async function issuedRow(trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string) {
  requireInvoiceRead(context, invoiceId);
  const row = await trx<IssuanceRow>("invoiceIssuances").where({ workspaceId: context.workspaceId, invoiceId }).first();
  if (!row) throw new AuthorizationAccessError();
  return { row, snapshot: checkedSnapshot(row) };
}

export async function readIssuedInvoice(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const { row, snapshot } = await issuedRow(trx, context, input.invoiceId);
    const business = { ...snapshot.content.business,
      logoPath: snapshot.content.business.logoPath ? `/api/invoices/${row.invoiceId}/logo` : null };
    const checkout = await trx(squareCheckouts).where({ workspaceId: context.workspaceId, invoiceId: row.invoiceId })
      .first<{ status: string }>('status');
    // Staff use the invoice-authorized logo route, not the captured settings URL.
    return invoiceIssuedStaffReadSchema.parse({ invoiceId: row.invoiceId,
      paper: { ...snapshot, content: { ...snapshot.content, business } },
      snapshotHash: row.snapshotHash, issuedAt: row.issuedAt.toISOString(), ...(checkout && { squareCheckoutStatus: checkout.status }) });
  });
}

export async function readInvoicePreview(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    requireInvoiceRead(context, input.invoiceId);
    const issued = await trx<IssuanceRow>("invoiceIssuances")
      .where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId }).first();
    if (issued) {
      const snapshot = checkedSnapshot(issued);
      return invoicePreviewReadSchema.parse({
        invoiceId: input.invoiceId,
        source: { state: "issued", number: snapshot.content.number, amounts: snapshot.amounts,
          content: { ...snapshot.content, business: { ...snapshot.content.business,
            logoPath: snapshot.content.business.logoPath ? `/api/invoices/${input.invoiceId}/logo` : null } } },
      });
    }
    const row = await findDraft(trx, context.workspaceId, input.invoiceId);
    const content = await draftPaperContent(trx, context.workspaceId, await valuesForRow(trx, row));
    const fileId = content.business.logoPath?.split("/").at(-1);
    return invoicePreviewReadSchema.parse({
      invoiceId: input.invoiceId,
      source: { state: "draft", content: { ...content, business: { ...content.business,
        logoPath: fileId ? `/api/invoices/${input.invoiceId}/preview-logo/${fileId}` : null } } },
    });
  });
}

export async function readInvoicePreviewLogo(
  db: Knex, storage: StorageAdapter, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoicePreviewLogoQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    requireInvoiceRead(context, input.invoiceId);
    await findDraft(trx, context.workspaceId, input.invoiceId);
    const defaults = await editorDefaults(trx, context.workspaceId);
    const path = defaults.paperBusiness.logoPath;
    if (path !== `/api/settings/estimates/logo/${input.fileId}`) throw new AuthorizationAccessError();
    const file = await logoFile(trx, context.workspaceId, path, false);
    if (!file) throw new InvoiceDraftValidationError("The invoice preview logo is unavailable.");
    const encrypted = await storage.get(file.storageKey);
    return decryptFile({
      ...deserializeDekEnvelope(Buffer.from(file.encryptedDekB64, "base64")),
      ...deserializeFileCiphertext(encrypted),
    }).plaintext;
  });
}

export async function readIssuedInvoiceLogo(
  db: Knex, storage: StorageAdapter, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const { snapshot } = await issuedRow(trx, context, input.invoiceId);
    const path = snapshot.content.business.logoPath;
    const file = path && await logoFile(trx, context.workspaceId, path, false);
    if (!file) throw new InvoiceDraftValidationError("The issued invoice logo is unavailable.");
    const encrypted = await storage.get(file.storageKey);
    return decryptFile({
      ...deserializeDekEnvelope(Buffer.from(file.encryptedDekB64, "base64")),
      ...deserializeFileCiphertext(encrypted),
    }).plaintext;
  });
}
