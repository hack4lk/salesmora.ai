"use client";

import { useId } from "react";
import { FormFeedback, MoneyText } from "@salesmora/ui";
import { DocumentPaperHeader } from "../../documents/document-paper-header/document-paper-header";
import { DocumentPaperItems } from "../../documents/document-paper-items/document-paper-items";
import { DocumentPaymentOption } from "../../documents/document-payment-option/document-payment-option";
import { EstimateBusinessLogo } from "../../estimates/estimate-business-logo";
import { estimatePaperDate, estimatePaperUnitPrice } from "../../estimates/estimate-preview-paper/estimate-preview-paper.preview";
import { invoicePaperData as c } from "./invoice-paper.data";
import { isInvoicePaperLogoPath, reviewInvoicePaper, type InvoicePaperSource } from "./invoice-paper.preview";

/** Rendering alone does not authorize or validate issuance of an invoice. */
export function InvoicePaper({ source, onLogoLoad, onLogoError }: {
  source: InvoicePaperSource; onLogoLoad?: (path: string) => void; onLogoError?: (path: string) => void;
}) {
  const id = useId();
  const result = reviewInvoicePaper(source);
  if (!result) return <div className="mx-auto max-w-letter bg-paper p-6">
    {source.state === "loading" ? <p role="status" className="m-0">{c.loading}</p>
      : <FormFeedback kind="error" message={source.state === "issued" ? c.invalidIssued : source.state === "error" ? c.failed : c.unavailable} />}
  </div>;
  const { content: d, calculation, amounts } = result;
  const amount = (cents: number | null | undefined) => cents === null || cents === undefined
    ? c.amountUnavailable : <MoneyText cents={cents} />;
  const total = amounts?.totalCents ?? calculation.totalCents;
  const subtotal = amounts?.subtotalCents ?? calculation.items.subtotalCents;
  const discount = amounts?.discountCents ?? calculation.discountCents;
  const tax = amounts?.taxCents ?? calculation.taxCents;
  const taxRate = calculation.taxRateMilliPercent;
  const number = source.state === "issued" ? source.number : c.assignedOnIssue;
  return <article aria-labelledby={`${id}-title`} className="letter-paper mx-auto box-border w-full max-w-letter bg-paper p-6 text-sm leading-5 text-ink sm:min-h-letter-page sm:p-12 print:m-0 print:min-h-0 print:w-auto print:max-w-none print:p-0 print:text-xs print:leading-4">
    {source.state === "draft" && <p className="mb-5 mt-0 border-2 border-ink p-3 font-semibold">{c.draft}</p>}
    <DocumentPaperHeader business={d.business} logo={<EstimateBusinessLogo name={d.business.name} logoPath={d.business.logoPath}
      isValidPath={isInvoicePaperLogoPath}
      onLoad={() => { if (d.business.logoPath) onLogoLoad?.(d.business.logoPath); }}
      onError={() => { if (d.business.logoPath) onLogoError?.(d.business.logoPath); }} />}
      title={c.title} number={number} missing={c.missing} />
    {d.business.logoPath !== null && !isInvoicePaperLogoPath(d.business.logoPath) && <FormFeedback kind="error" message={c.invalidLogo} />}
    <h1 id={`${id}-title`} className="mb-0 mt-5 break-after-avoid text-xl font-semibold wrap-anywhere print:mt-3 print:text-base">{d.name.trim() || c.missing}</h1>
    {d.paymentLink && <div className="mt-5 print:mt-3"><DocumentPaymentOption value={d.paymentLink} copy={c.paymentCopy} showCustomerCallout /></div>}
    <div className="my-5 grid min-w-0 gap-5 sm:grid-cols-2 print:my-3 print:grid-cols-2">
      <section aria-labelledby={`${id}-recipient`} className="min-w-0">
        <h2 id={`${id}-recipient`} className="m-0 text-sm font-semibold uppercase tracking-wide text-muted print:text-xs">{c.billTo}</h2>
        <p className="mb-0 mt-2 font-semibold wrap-anywhere">{d.recipientName.trim() || c.missing}</p>
        {d.recipientEmail.trim() && <p className="m-0 wrap-anywhere">{d.recipientEmail}</p>}
        <p className="mb-0 mt-2 font-semibold">{c.serviceAddress}</p>
        <p className="m-0 whitespace-pre-wrap wrap-anywhere">{d.serviceAddress.trim() || c.missing}</p>
      </section>
      <dl className="m-0 grid min-w-0 content-start gap-2 print:gap-1">
        {([
          [c.issueDate, estimatePaperDate(d.issueDate) ?? (d.issueDate ? c.invalidDate : c.missing)],
          [c.dueDate, estimatePaperDate(d.dueDate) ?? (d.dueDate ? c.invalidDate : c.missing)],
          [c.paymentTerms, d.paymentTerms.trim() || c.missing],
          [c.preparedBy, d.preparedBy],
        ] as const).filter(([, value]) => !!value.trim()).map(([label, value]) =>
          <div key={label} className="grid min-w-0 grid-cols-2 gap-2 border-b border-line pb-1 print:pb-0">
            <dt className="text-muted">{label}</dt><dd className="m-0 text-right whitespace-pre-wrap wrap-anywhere">{value}</dd>
          </div>)}
      </dl>
    </div>
    {d.scope.trim() && <section className="mb-5 min-w-0 rounded-lg border border-line bg-canvas p-3 print:mb-2 print:bg-paper print:p-1.5">
      <h2 className="m-0 mb-2 break-after-avoid text-base font-semibold print:mb-1 print:text-sm">{c.scope}</h2>
      <p className="paper-prose m-0 whitespace-pre-wrap wrap-anywhere">{d.scope}</p>
    </section>}
    <section className="min-w-0">
      <DocumentPaperItems copy={c} items={d.items.map((line, index) => {
        const item = calculation.items.items[index];
        const invalid = !item || Object.keys(item.errors).length > 0;
        return { ...line, invalid, unitPriceCents: estimatePaperUnitPrice({ ...line, unit: line.unit ?? "" }),
          amountCents: invalid ? null : amounts?.lineAmountsCents[index] ?? item.amountCents };
      })} />
      <dl className="mb-0 ml-auto mt-4 grid max-w-sm break-inside-avoid gap-2 print:mt-3 print:gap-0.5">
        {([[c.subtotal, subtotal], [c.discount, discount ? -discount : discount],
          [taxRate === null ? c.taxUnavailable : c.tax(String(taxRate / 1000)), tax], [c.total, total]] as const)
          .map(([label, cents]) => <div key={label} className={`flex min-w-0 flex-wrap justify-between gap-x-4 gap-y-1 ${label === c.total ? "border-t border-ink pt-2 text-base font-bold print:text-sm" : ""}`}>
            <dt>{label}</dt><dd className="m-0 font-semibold wrap-anywhere">{amount(cents)}</dd>
          </div>)}
      </dl>
    </section>
    {([[c.message, d.message], [c.terms, d.termsNote]] as const)
      .filter(([, text]) => !!text.trim()).map(([label, text]) => <section key={label} className="mt-5 min-w-0 print:mt-3">
        <h2 className="m-0 mb-2 break-after-avoid text-base font-semibold print:mb-1 print:text-sm">{label}</h2>
        <p className="paper-prose m-0 whitespace-pre-wrap wrap-anywhere">{text}</p>
      </section>)}
    <footer className="mt-5 flex break-inside-avoid flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs text-muted print:mt-3 print:pt-2">
      <span className="wrap-anywhere">{c.footer(d.business.name.trim() || c.missing, number)}
        {d.business.licenseLine.trim() && <span className="block">{d.business.licenseLine}</span>}</span>
    </footer>
  </article>;
}
