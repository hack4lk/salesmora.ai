type AcceptedChangeOrder = {
  id: string;
  number: string;
  title: string;
  deltaCents: number;
};

export type InvoiceChangeOrderCoverage = "included" | "separate";
export type InvoiceChangeOrderSelections = Readonly<Partial<Record<string, InvoiceChangeOrderCoverage>>>;

export type InvoiceChangeOrderCoverageConfirmation = {
  draftVersion: number;
  acceptedSetVersion: string;
  selections: InvoiceChangeOrderSelections;
};

export type InvoiceChangeOrderConversionView = {
  kind: "conversion";
  originalTotalCents: number;
  acceptedDeltaCents: number;
  agreedTotalCents: number;
  orders: readonly AcceptedChangeOrder[];
};

export type InvoiceEditorChangeOrderView = Omit<InvoiceChangeOrderConversionView, "kind"> & {
  kind: "editor";
  invoiceTotalCents: number | null;
};

export type InvoiceDraftChangeOrderView = {
  kind: "draft";
  originalTotalCents: number;
  invoiceTotalCents: number;
  agreedTotalCents: number;
  orders: readonly AcceptedChangeOrder[];
  draftVersion: number;
  acceptedSetVersion: string;
  selections: InvoiceChangeOrderSelections;
  confirmation?: InvoiceChangeOrderCoverageConfirmation;
};

export type InvoiceIssuedChangeOrderView = {
  kind: "issued";
  invoiceTotalCents: number;
  agreedTotalCents: number;
  recordedPaymentCents?: number;
  orders: readonly (AcceptedChangeOrder & { disposition: InvoiceChangeOrderCoverage | "after-issue" })[];
};

export type InvoiceChangeOrderReviewView = InvoiceChangeOrderConversionView | InvoiceEditorChangeOrderView | InvoiceDraftChangeOrderView | InvoiceIssuedChangeOrderView;

export function isInvoiceChangeOrderCoverage(value: string | undefined): value is InvoiceChangeOrderCoverage {
  return value === "included" || value === "separate";
}

export function hasInvoiceChangeOrderSelections(view: InvoiceDraftChangeOrderView) {
  return view.orders.every(order => isInvoiceChangeOrderCoverage(view.selections[order.id]));
}

/** Presentation gate only. The issuer must recheck the approved draft and order set. */
export function isInvoiceChangeOrderReviewReady(view: InvoiceDraftChangeOrderView) {
  if (view.orders.length === 0) return true;
  const confirmation = view.confirmation;
  return !!confirmation && confirmation.draftVersion === view.draftVersion
    && confirmation.acceptedSetVersion === view.acceptedSetVersion && hasInvoiceChangeOrderSelections(view)
    && view.orders.every(order => confirmation.selections[order.id] === view.selections[order.id]);
}

export const invoiceChangeOrderReviewData = {
  title: "Accepted change orders",
  original: "Original accepted estimate",
  acceptedChanges: "Net accepted changes",
  agreed: "Current agreed total",
  conversionHint: "New invoice drafts include the accepted changes in their line items.",
  draftAmount: "Invoice draft total",
  issuedAmount: "Issued invoice total",
  paymentAmount: "Recorded payment",
  draftHint: "Record which accepted orders are included in this draft and which need separate billing review.",
  coverage: "Invoice coverage",
  choose: "Choose coverage",
  included: "Included in this invoice",
  separate: "Handle separately",
  confirm: "Confirm which changes are covered",
  confirming: "Confirming coverage…",
  confirmed: "Coverage confirmed.",
  required: "Choose coverage for each accepted order before issuing.",
  selectedAmount: "Net changes covered by this selection",
  mismatch: "The invoice total differs from the original estimate plus this selection. Check the invoice details before confirming.",
  staleDraft: "The draft changed. Confirm coverage again before issuing.",
  staleChanges: "The accepted change orders changed. Confirm coverage again before issuing.",
  needsReview: "Needs billing review",
  needsSeparateReview: (count: number) => count === 1 ? "One order needs separate billing review." : `${count} orders need separate billing review.`,
  issuedHint: "Handle changes that need billing review through your existing billing process.",
  noOrders: "There are no accepted change orders.",
  loadFailed: "Accepted change orders could not be loaded.",
  confirmFailed: "Change order coverage could not be confirmed.",
  includedAfterIssue: "Included in issued invoice",
  separateAfterIssue: "Needs separate billing review",
  acceptedAfterIssue: "Accepted after invoice issue · Needs billing review",
} as const;
