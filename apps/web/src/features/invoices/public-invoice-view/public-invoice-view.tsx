"use client";

import { DocumentPaymentOption } from "../../documents/document-payment-option/document-payment-option";
import { InvoicePaper } from "../invoice-paper/invoice-paper";
import { publicInvoiceViewData as c } from "./public-invoice-view.data";
import { reviewPublicInvoice, type PublicInvoicePaymentStatus, type PublicInvoiceSource } from "./public-invoice-view.preview";

export function PublicInvoiceView({ source }: {
  source: PublicInvoiceSource;
}) {
  const review = reviewPublicInvoice(source);
  return <main aria-label={c.region} className="min-h-screen min-w-0 bg-canvas p-4 text-ink sm:p-8 print:min-h-0 print:bg-paper print:p-0">
    <meta name="robots" content="noindex, nofollow" />
    <meta name="referrer" content="no-referrer" />
    {review.state === "ready" ? <ReadyInvoice source={review} /> : review.state === "loading"
      ? <div className="mx-auto max-w-letter bg-paper p-6">
        <p role="status" className="m-0 text-base">{c.loading}</p>
      </div>
      : <div className="mx-auto grid w-full max-w-letter gap-4 rounded-2xl border border-line bg-paper p-6 sm:p-8">
        <h1 className="m-0 text-xl font-semibold wrap-anywhere">
          {review.state === "error" ? c.errorTitle : c.unavailableTitle}
        </h1>
        <p className="m-0 leading-6">
          {review.state === "error" ? c.errorMessage : c.unavailableMessage}
        </p>
        {review.state === "error" && <p className="m-0 text-sm leading-6 text-muted">{c.refresh}</p>}
      </div>}
  </main>;
}

function ReadyInvoice({ source }: {
  source: Extract<PublicInvoiceSource, { state: "ready" }>;
}) {
  const { paper, paymentStatus } = source;
  const businessName = paper.content.business.name;
  const publicPaper = {
    ...paper,
    content: { ...paper.content, paymentLink: undefined },
  };
  const squarePaymentUrl = source.customerResponse?.status === "declined" ? undefined : source.squarePaymentUrl;
  const paymentLink = squarePaymentUrl ?? paper.content.paymentLink ?? "";
  const canPay = paymentStatus === "unpaid" || paymentStatus === "overdue";
  return <>
    <header className="mx-auto mb-6 flex max-w-6xl flex-wrap items-center justify-between gap-4 print:hidden">
      <p className="m-0 text-xl font-bold">{c.brand}</p>
      <span className="rounded-full border border-line bg-paper px-3 py-2 text-sm font-semibold text-muted">{c.secure}</span>
    </header>
    <div className="mx-auto max-w-6xl print:m-0 print:max-w-none">
      <div className="mb-5 print:hidden">
        <p className="m-0 text-xl font-semibold">{c.heading(businessName)}</p>
        <p className="mb-0 mt-2 max-w-3xl text-sm leading-6 text-muted">{c.guidance}</p>
      </div>
      <div className="mx-auto grid min-w-0 max-w-letter gap-6 print:block print:max-w-none">
        <aside aria-label={c.statusRegion} className="grid content-start gap-4 rounded-2xl border border-line bg-paper p-6 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="m-0 text-lg font-semibold">{c.paymentStatus}</h2>
            <span className={statusBadge(paymentStatus)}>{c.statuses[paymentStatus]}</span>
          </div>
          <p className="m-0 text-sm leading-6">{statusMessage(paymentStatus, paper.content.dueDate)}</p>
          {canPay && paymentLink
            ? <DocumentPaymentOption value={paymentLink} copy={squarePaymentUrl ? { ...c.payment, action: c.payWithSquare } : c.payment} showCustomerCallout />
            : canPay && <p className="m-0 text-sm leading-6 text-muted">{source.squarePaymentPending ? c.squarePaymentPending : c.noPaymentLink}</p>}
        </aside>
        <InvoicePaper source={publicPaper} />
      </div>
    </div>
  </>;
}

function statusBadge(status: PublicInvoicePaymentStatus): string {
  const appearance = status === "overdue" ? "bg-amber-100 text-amber-900"
    : status === "paid" ? "bg-emerald-100 text-emerald-900"
      : "bg-canvas text-muted";
  return `rounded-full px-3 py-1 text-sm font-bold ${appearance}`;
}

function statusMessage(status: PublicInvoicePaymentStatus, dueDate: string): string {
  if (status === "unpaid") return c.messages.unpaid(formatDate(dueDate));
  return c.messages[status];
}

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(date);
}
