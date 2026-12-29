import type { Knex } from "knex";
import {
  invoiceChangeOrderBillingReviewSchema, invoiceChangeOrderConfirmationSchema, invoiceChangeOrderCoverageQuerySchema,
  type PermissionId,
} from "@salesmora/contracts";
import { invoicePricingMatches } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceRead, type WorkspaceIdentity } from "../authorization/store";
import { findDraft, mayIssueInvoice, requireCurrentContext, requireInvoiceRead, valuesForRow } from "./drafts";
import {
  coverageConfirmation, latestInvoiceChangeOrderCoverage, matchesInvoiceChangeOrderCoverage, readInvoiceAcceptedChangeOrders,
} from "./change-order-coverage";
import { verifyInvoiceIssuedSnapshot } from "./issuance";
import { currentInvoicePayment } from "./payments";

export async function readInvoiceChangeOrderBillingReview(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const { workspaceId, invoiceId } = invoiceChangeOrderCoverageQuerySchema.parse(raw);
  if (workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    requireInvoiceRead(context, invoiceId);
    const scope = { workspaceId, invoiceId };
    const issued = await trx("invoiceIssuances").where(scope)
      .first<{ number: number; issuedAt: Date; snapshot: unknown; snapshotHash: string }>("number", "issuedAt", "snapshot", "snapshotHash");
    const draft = issued ? null : await findDraft(trx, workspaceId, invoiceId);
    const accepted = await readInvoiceAcceptedChangeOrders(trx, context, invoiceId);
    if (!accepted) return null;
    if (draft) {
      await requireCurrentContext(trx, context, draft);
      const saved = await latestInvoiceChangeOrderCoverage(trx, workspaceId, invoiceId);
      const prior = saved && coverageConfirmation(saved);
      const confirmation = prior && matchesInvoiceChangeOrderCoverage(prior, draft.version, accepted) ? prior : undefined;
      const values = await valuesForRow(trx, draft);
      const { agreedPricing } = accepted;
      const pricingStatus = invoicePricingMatches(values, agreedPricing) ? "current"
        : accepted.priorItems.some(items => invoicePricingMatches(values, { items, totals: agreedPricing.totals }))
          ? "prior-agreement" : "edited";
      const selections = { ...Object.fromEntries(pricingStatus === "current" ? accepted.orders.map(({ id }) => [id, "included"]) : []),
        ...Object.fromEntries(accepted.orders.flatMap(({ id }) =>
          prior && Object.hasOwn(prior.selections, id) ? [[id, prior.selections[id]]] : [])) };
      return invoiceChangeOrderBillingReviewSchema.parse({
        kind: "draft", ...accepted.totals, orders: accepted.orders, invoiceTotalCents: draft.totalCents === null ? null : Number(draft.totalCents),
        draftVersion: draft.version, acceptedSetVersion: accepted.acceptedSetVersion,
        canConfirm: mayIssueInvoice(context, invoiceId), selections, agreedPricing, pricingStatus, ...(confirmation && { confirmation }),
      });
    }
    if (!issued) throw new AuthorizationAccessError();
    const snapshot = verifyInvoiceIssuedSnapshot(issued.snapshot, issued.number, issued.snapshotHash);
    const invoiceTotalCents = snapshot.amounts.totalCents;
    const payment = await currentInvoicePayment(trx, workspaceId, invoiceId, invoiceTotalCents);
    const saved = await trx("invoice_issued_change_order_coverage as issued")
      .join("invoice_change_order_coverage as review", function () {
        this.on("review.workspaceId", "issued.workspaceId").andOn("review.invoiceId", "issued.invoiceId").andOn("review.id", "issued.coverageId");
      })
      .where({ "issued.workspaceId": workspaceId, "issued.invoiceId": invoiceId })
      .first("review.id", "review.draftVersion", "review.acceptedSetVersion", "review.selections");
    const selections = saved ? invoiceChangeOrderConfirmationSchema.parse(saved).selections : {};
    const orders = accepted.orders.map(order => {
      const acceptedAt = accepted.acceptedAt.get(order.id);
      const disposition = selections[order.id] ?? (saved || (acceptedAt && acceptedAt >= issued.issuedAt) ? "after-issue" : "separate");
      return { ...order, disposition };
    });
    return invoiceChangeOrderBillingReviewSchema.parse({
      kind: "issued", ...accepted.totals, invoiceTotalCents, orders,
      ...(payment && { recordedPaymentCents: Number(payment.amountCents) }),
    });
  });
}
