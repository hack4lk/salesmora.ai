import { invoicePaperIssuedFixture, invoicePaperFixture } from "../invoice-paper/invoice-paper.data";
import type { PublicInvoiceSource } from "./public-invoice-view.preview";

export const publicInvoiceViewData = {
  region: "Customer invoice",
  brand: "SalesMora",
  secure: "Secure invoice page",
  heading: (business: string) => `Invoice from ${business}`,
  guidance: "Review the issued invoice and its current payment status. This page shows the frozen customer-facing document.",
  loading: "Loading invoice...",
  errorTitle: "We couldn't load this invoice",
  errorMessage: "Refresh this page to try again. If the problem continues, contact the business that sent you this link.",
  unavailableTitle: "This invoice is unavailable",
  unavailableMessage: "This invoice page may have been withdrawn. Contact the business that sent you this link for help.",
  refresh: "Refresh this page to try again.",
  statusRegion: "Invoice status",
  paymentStatus: "Payment status",
  statuses: {
    unpaid: "Unpaid",
    overdue: "Overdue",
    paid: "Paid",
    "no-payment-required": "No payment required",
  },
  messages: {
    unpaid: (date: string) => `Payment is due by ${date}.`,
    overdue: "The due date has passed. You can still use the payment option below.",
    paid: "The business's records show that this invoice has been paid.",
    "no-payment-required": "No payment is required for this invoice.",
  },
  payment: {
    title: "Payment option",
    field: "Payment link",
    hint: "Open the external payment website to pay this invoice.",
    action: "Open payment link",
    external: "opens an external payment website",
    printedLink: "External payment link",
  },
  squarePaymentPending: "The Square payment link is being prepared. Refresh this page shortly.",
  payWithSquare: "Pay with Square",
  noPaymentLink: "No online payment link is available. Contact the business to arrange payment.",
  stories: {
    notice: "Fictional data. Nothing is issued, fetched, stored, or paid.",
    business: "Harbor Home Services",
    businessAddress: "245 Atlantic Avenue\nBrooklyn, NY 11201",
    businessPhone: "(718) 555-0148",
    businessEmail: "invoices@example.test",
    recipient: "Jordan Lee",
    recipientEmail: "jordan@example.test",
    address: "14 Harbor Lane",
    name: "Kitchen refresh",
    scope: "Install the agreed cabinet hardware and complete the final walkthrough.",
    item: "Cabinet hardware and installation",
    paymentTerms: "Payment is due within 30 days.",
    dueDate: "Dec 27, 2026",
    pastDueDate: "Oct 31, 2026",
    private: "PUBLIC_INVOICE_PRIVATE_SENTINEL",
  },
} as const;

const s = publicInvoiceViewData.stories;
const publicPaper = {
  ...invoicePaperIssuedFixture,
  number: "INV-1048",
  content: {
    ...invoicePaperFixture,
    business: {
      ...invoicePaperFixture.business,
      name: s.business,
      address: s.businessAddress,
      phone: s.businessPhone,
      email: s.businessEmail,
      licenseLine: "",
    },
    recipientName: s.recipient,
    recipientEmail: s.recipientEmail,
    serviceAddress: s.address,
    name: s.name,
    scope: s.scope,
    items: [{ ...invoicePaperFixture.items[0], description: s.item }],
    paymentTerms: s.paymentTerms,
  },
};

export const publicInvoiceFixture: Extract<PublicInvoiceSource, { state: "ready" }> = {
  state: "ready",
  paymentStatus: "unpaid",
  paper: publicPaper,
};

export const publicInvoiceZeroTotalFixture: Extract<PublicInvoiceSource, { state: "ready" }> = {
  state: "ready",
  paymentStatus: "no-payment-required",
  paper: {
    ...publicPaper,
    content: {
      ...publicPaper.content,
      items: [{ ...publicPaper.content.items[0], unitPrice: "0", included: true }],
    },
    amounts: {
      lineAmountsCents: [0],
      subtotalCents: 0,
      discountCents: 0,
      taxCents: 0,
      totalCents: 0,
    },
  },
};
