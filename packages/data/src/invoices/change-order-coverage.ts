import type { Knex } from "knex";
import {
  confirmInvoiceChangeOrderCoverageSchema, invoiceAgreedPricingSchema, invoiceChangeOrderConfirmationSchema,
  type AuthorizationContext, type EstimateChangeOrderAgreedItem, type PermissionId,
} from "@salesmora/contracts";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, type WorkspaceIdentity } from "../authorization/store";
import { changeOrderFingerprint, changeOrderNumber, loadChangeOrderContext, verifiedChangeOrderSnapshot } from "../estimates/change-order-context";
import { findDraft, InvoiceDraftConflictError, InvoiceDraftValidationError, mayIssueInvoice, requireCurrentContext, requireInvoiceRead } from "./drafts";

type EstimateBinding = { estimateId: string; estimateNumber: number; estimateRevision: number; snapshotHash: string };
type AcceptedRow = {
  id: string; customerId: string | null; sequence: number; content: unknown; contentHash: string;
  orderVersion: number; acceptedAt: Date | null; acceptedVersion: number | null;
};
type CoverageRow = {
  workspaceId: string; invoiceId: string; id: string; draftVersion: number; acceptedSetVersion: string; selections: unknown;
  sequence: number; actorId: string | null; requestHash: string;
};
type Confirmation = ReturnType<typeof invoiceChangeOrderConfirmationSchema.parse>;
const noBillableItems = { description: "No billable items remain", quantity: "1", unitPrice: "0", unit: "", taxable: false, included: true };

function invoiceItemsForAgreement(items: readonly EstimateChangeOrderAgreedItem[]) {
  return items.length ? items.map(({ description, quantity, unitPrice, unit, taxable, included }) =>
    ({ description, quantity, unitPrice, unit, taxable, included })) : [noBillableItems];
}

export class InvoiceChangeOrderCoverageError extends InvoiceDraftConflictError {
  constructor() {
    super();
    this.message = "Confirm change order coverage for the current invoice draft and accepted orders before issuing.";
  }
}

export async function acceptedInvoiceChangeOrders(
  trx: Knex.Transaction, context: AuthorizationContext, binding: EstimateBinding, customerId: string, lock = false,
) {
  const { workspaceId } = context;
  const rows = await trx("estimate_change_orders as co")
    .leftJoin("estimate_change_order_snapshots as frozen", function () {
      this.on("frozen.workspaceId", "co.workspaceId").andOn("frozen.orderId", "co.id");
    })
    .leftJoin("estimate_change_order_decisions as decision", function () {
      this.on("decision.workspaceId", "co.workspaceId").andOn("decision.orderId", "co.id")
        .andOnVal("decision.outcome", "accepted").andOnNull("decision.previousDecisionId");
    })
    .where({ "co.workspaceId": workspaceId, "co.estimateId": binding.estimateId, "co.status": "accepted" })
    .orderBy("co.sequence")
    .select<AcceptedRow[]>("co.id", "co.customerId", "co.sequence", "frozen.content", "frozen.contentHash", "frozen.orderVersion",
      "decision.createdAt as acceptedAt", "decision.orderVersion as acceptedVersion");
  if (!rows.length) return null;

  // Workspace mutations serialize before locking the source estimate and then the invoice.
  const source = await loadChangeOrderContext(trx, context, binding.estimateId, lock);
  const { agreement } = source;
  if (source.customerId !== customerId || source.sourceSnapshotHash !== binding.snapshotHash ||
      source.row.estimateNumber !== binding.estimateNumber || source.row.revision !== binding.estimateRevision) {
    throw new InvoiceDraftValidationError("The change orders no longer match the invoice's source estimate or customer.");
  }
  let runningTotal = agreement.originalTotalCents;
  const priorItems = [source.snapshot.content.items];
  const orders = rows.map((row, index) => {
    const frozen = verifiedChangeOrderSnapshot(row);
    if (!frozen || !row.acceptedAt || row.acceptedVersion !== row.orderVersion + 1 ||
        (row.customerId !== customerId && (row.customerId !== null || source.row.parentType !== "lead")) ||
        frozen.document.number !== changeOrderNumber(row.sequence) ||
        frozen.basis.estimateId !== binding.estimateId || frozen.basis.estimateRevision !== binding.estimateRevision ||
        frozen.basis.estimateSnapshotId !== agreement.basis.estimateSnapshotId || frozen.basis.agreementVersion !== index ||
        frozen.document.originalTotalCents !== agreement.originalTotalCents || frozen.document.before.totalCents !== runningTotal) {
      throw new InvoiceDraftValidationError("The accepted change order history could not be verified.");
    }
    runningTotal = frozen.document.after.totalCents;
    if (index < rows.length - 1) priorItems.push(invoiceItemsForAgreement(frozen.agreedItems));
    return {
      id: row.id, number: frozen.document.number, title: frozen.document.title,
      deltaCents: frozen.document.deltaCents, depositReviewRequired: !!frozen.depositReview,
    };
  });
  if (runningTotal !== agreement.agreedTotalCents || rows.length !== agreement.basis.agreementVersion) {
    throw new InvoiceDraftValidationError("The accepted change order total could not be verified.");
  }
  const { originalTotalCents, agreedTotalCents } = agreement;
  return {
    agreedPricing: invoiceAgreedPricingSchema.parse({
      items: invoiceItemsForAgreement(agreement.items),
      totals: { discount: source.snapshot.content.discount, taxRate: source.snapshot.content.taxRate },
    }),
    priorItems,
    totals: { originalTotalCents, acceptedDeltaCents: agreedTotalCents - originalTotalCents, agreedTotalCents },
    orders,
    acceptedSetVersion: changeOrderFingerprint([agreement.basis.estimateSnapshotId, rows.map(row => [row.id, row.contentHash])]),
    acceptedAt: new Map(rows.map(row => [row.id, row.acceptedAt])),
  };
}

export async function readInvoiceAcceptedChangeOrders(trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string, lock = false) {
  const { workspaceId } = context;
  const binding = await trx("invoiceEstimateConversions").where({ workspaceId, invoiceId }).first<EstimateBinding>();
  if (!binding) return null;
  const invoice = await trx("invoices").where({ workspaceId, id: invoiceId }).first<{ customerId: string }>("customerId");
  if (!invoice) throw new AuthorizationAccessError();
  return acceptedInvoiceChangeOrders(trx, context, binding, invoice.customerId, lock);
}

type AcceptedSet = NonNullable<Awaited<ReturnType<typeof acceptedInvoiceChangeOrders>>>;

export function latestInvoiceChangeOrderCoverage(trx: Knex.Transaction, workspaceId: string, invoiceId: string) {
  return trx<CoverageRow>("invoice_change_order_coverage").where({ workspaceId, invoiceId }).orderBy("sequence", "desc").first();
}

export function coverageConfirmation(row: CoverageRow) {
  return invoiceChangeOrderConfirmationSchema.parse({
    id: row.id, draftVersion: row.draftVersion, acceptedSetVersion: row.acceptedSetVersion, selections: row.selections,
  });
}

export function matchesInvoiceChangeOrderCoverage(confirmation: Confirmation, draftVersion: number, accepted: AcceptedSet) {
  return confirmation.draftVersion === draftVersion && confirmation.acceptedSetVersion === accepted.acceptedSetVersion &&
    Object.keys(confirmation.selections).length === accepted.orders.length &&
    accepted.orders.every(order => Object.hasOwn(confirmation.selections, order.id));
}

export async function requireInvoiceChangeOrderCoverage(
  trx: Knex.Transaction, workspaceId: string, invoiceId: string, draftVersion: number,
  accepted: AcceptedSet | null, confirmationId: string | undefined,
) {
  if (!accepted && !confirmationId) return;
  const latest = await latestInvoiceChangeOrderCoverage(trx, workspaceId, invoiceId);
  if (!accepted || !latest || latest.id !== confirmationId ||
      !matchesInvoiceChangeOrderCoverage(coverageConfirmation(latest), draftVersion, accepted)) {
    throw new InvoiceChangeOrderCoverageError();
  }
  return latest.id;
}

export async function confirmInvoiceChangeOrderCoverage(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = confirmInvoiceChangeOrderCoverageSchema.parse(raw);
  const { workspaceId, invoiceId, submissionId, draftVersion, acceptedSetVersion } = input;
  if (workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireInvoiceRead(context, invoiceId);
    if (!mayIssueInvoice(context, invoiceId)) throw new AuthorizationAccessError();
    const accepted = await readInvoiceAcceptedChangeOrders(trx, context, invoiceId, true);
    const invoice = await findDraft(trx, workspaceId, invoiceId, true);
    await requireCurrentContext(trx, context, invoice);
    if (!accepted || invoice.version !== draftVersion || accepted.acceptedSetVersion !== acceptedSetVersion) {
      throw new InvoiceChangeOrderCoverageError();
    }
    const selections = Object.fromEntries(accepted.orders.flatMap(({ id }) =>
      Object.hasOwn(input.selections, id) ? [[id, input.selections[id]]] : []));
    if (Object.keys(selections).length !== accepted.orders.length || Object.keys(input.selections).length !== accepted.orders.length) {
      throw new InvoiceDraftValidationError("Choose coverage for every accepted change order.");
    }
    const requestHash = changeOrderFingerprint({ ...input, selections });
    const prior = await trx<CoverageRow>("invoice_change_order_coverage").where({ workspaceId, id: submissionId }).first();
    const latest = await latestInvoiceChangeOrderCoverage(trx, workspaceId, invoiceId);
    if (prior) {
      if (prior.actorId !== identity.userId || prior.invoiceId !== invoiceId || prior.requestHash !== requestHash || latest?.id !== prior.id) {
        throw new InvoiceChangeOrderCoverageError();
      }
      return coverageConfirmation(prior);
    }
    const confirmation = invoiceChangeOrderConfirmationSchema.parse({ id: submissionId, draftVersion, acceptedSetVersion, selections });
    await trx("invoice_change_order_coverage").insert({ ...confirmation, selections: JSON.stringify(selections), workspaceId, invoiceId,
      actorId: identity.userId, requestHash, sequence: (latest?.sequence ?? 0) + 1 });
    return confirmation;
  });
}
