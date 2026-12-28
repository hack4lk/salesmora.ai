import { invoiceChangeOrderBillingReviewSchema } from "@salesmora/contracts";
import { apiRequest } from "../../api/api-request";
import { invoiceChangeOrderReviewData as c } from "./invoice-change-order-review.data";

export function invoiceChangeOrderReviewPath(invoiceId: string) {
  return `/api/invoices/${encodeURIComponent(invoiceId)}/change-orders`;
}

export function readInvoiceChangeOrderReview(workspaceId: string, invoiceId: string, signal?: AbortSignal) {
  return apiRequest(`${invoiceChangeOrderReviewPath(invoiceId)}?workspace=${encodeURIComponent(workspaceId)}`, {
    parse: invoiceChangeOrderBillingReviewSchema.nullable().parse, failureMessage: c.loadFailed, signal,
  });
}
