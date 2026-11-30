import { reviewInvoicePaper, type InvoicePaperSource } from "../invoice-paper/invoice-paper.preview";
import type { InvoiceCustomerResponse } from "@salesmora/contracts";

export type PublicInvoicePaymentStatus = "unpaid" | "overdue" | "paid" | "no-payment-required";

export type PublicInvoiceSource =
  | {
    state: "ready";
    paymentStatus: PublicInvoicePaymentStatus;
    invoiceId?: string;
    snapshotHash?: string;
    customerResponse?: InvoiceCustomerResponse;
    paper: Extract<InvoicePaperSource, { state: "issued" }>;
  }
  | { state: "loading" | "error" | "unavailable" };

export function reviewPublicInvoice(source: PublicInvoiceSource): PublicInvoiceSource {
  if (source.state !== "ready") return source;

  const paper = reviewInvoicePaper(source.paper);
  const { business, recipientName, issueDate, dueDate } = source.paper.content;
  const total = source.paper.amounts.totalCents;
  const requiredDetailsPresent = !!business.name.trim() && !!recipientName.trim() && !!issueDate && !!dueDate;
  const paymentStatusMatchesTotal = total === 0
    ? source.paymentStatus === "no-payment-required"
    : total > 0 && source.paymentStatus !== "no-payment-required";

  if (!paper || !requiredDetailsPresent || !paymentStatusMatchesTotal) return { state: "unavailable" };
  return source;
}
