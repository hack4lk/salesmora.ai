import { invoicePaperDraftFixture, invoicePaperIssuedFixture } from "../invoice-paper/invoice-paper.data";
import type {
  InvoiceChangeOrderConversionView,
  InvoiceChangeOrderSelections,
  InvoiceDraftChangeOrderView,
  InvoiceIssuedChangeOrderView,
} from "./invoice-change-order-review.data";

const pantry = { id: "pantry", number: "CO-01", title: "Add pantry shelving", deltaCents: 120_000 };
const backsplash = { id: "backsplash", number: "CO-02", title: "Remove tile backsplash", deltaCents: -40_000 };
const lighting = { id: "lighting", number: "CO-03", title: "Add under-cabinet lighting", deltaCents: 30_000 };
export const dimmer = { id: "dimmer", number: "CO-04", title: "Add dimmer switch", deltaCents: 15_000 };

export const conversionChangeOrders: InvoiceChangeOrderConversionView = {
  kind: "conversion",
  originalTotalCents: 1_000_000,
  acceptedDeltaCents: 110_000,
  agreedTotalCents: 1_110_000,
  orders: [pantry, backsplash, lighting],
};

export const coverageSelections: InvoiceChangeOrderSelections = {
  pantry: "included", backsplash: "included", lighting: "separate",
};

export const draftChangeOrders: InvoiceDraftChangeOrderView = {
  kind: "draft",
  originalTotalCents: conversionChangeOrders.originalTotalCents,
  agreedTotalCents: conversionChangeOrders.agreedTotalCents,
  orders: conversionChangeOrders.orders,
  invoiceTotalCents: 1_080_000,
  draftVersion: 1,
  acceptedSetVersion: "orders-1",
  selections: {},
};

export const confirmedChangeOrders: InvoiceDraftChangeOrderView = {
  ...draftChangeOrders,
  selections: coverageSelections,
  confirmation: { draftVersion: 1, acceptedSetVersion: "orders-1", selections: coverageSelections },
};

export const issuedChangeOrders: InvoiceIssuedChangeOrderView = {
  kind: "issued",
  invoiceTotalCents: 1_080_000,
  agreedTotalCents: 1_110_000,
  orders: [
    { ...pantry, disposition: "included" },
    { ...backsplash, disposition: "included" },
    { ...lighting, disposition: "after-issue" },
  ],
};

export const paidChangeOrders: InvoiceIssuedChangeOrderView = {
  ...issuedChangeOrders,
  recordedPaymentCents: 1_080_000,
  agreedTotalCents: 1_040_000,
  orders: [
    ...issuedChangeOrders.orders.slice(0, 2),
    { id: "shelf", number: "CO-03", title: "Remove one pantry shelf", deltaCents: -40_000, disposition: "after-issue" },
  ],
};

export const changeOrderInvoiceDraft: typeof invoicePaperDraftFixture = {
  ...invoicePaperDraftFixture,
  content: {
    ...invoicePaperDraftFixture.content,
    name: "Kitchen remodel invoice",
    paymentLink: "",
    items: [{ description: "Kitchen remodel", quantity: "1", unitPrice: "10800.00", taxable: false, included: false }],
  },
};

export const changeOrderInvoiceIssued: typeof invoicePaperIssuedFixture = {
  ...invoicePaperIssuedFixture,
  content: changeOrderInvoiceDraft.content,
  amounts: { lineAmountsCents: [1_080_000], subtotalCents: 1_080_000, discountCents: 0, taxCents: 0, totalCents: 1_080_000 },
};
