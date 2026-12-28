import { useId, type ReactNode } from "react";
import { MoneyText } from "@salesmora/ui";
import { DocumentPaperHeader } from "../../documents/document-paper-header/document-paper-header";
import { EstimateChangeOrderAmount } from "../estimate-change-orders/estimate-change-orders";
import { estimateDate } from "../estimate-ui";
import { changeOrderSharingData as c, type EstimateChangeOrderDocument } from "./estimate-change-order-sharing.data";

function PaperAmount({ label, children, total = false }: { label: string; children: ReactNode; total?: boolean }) {
  return <div className={`flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 ${total ? "border-t border-line pt-2 font-semibold" : ""}`}>
    <dt className={total ? "" : "text-muted"}>{label}</dt>
    <dd className={`m-0 font-semibold ${total ? "text-lg" : ""}`}>{children}</dd>
  </div>;
}

/** Customer document only. Review, delivery, and decision controls belong to its hosts. */
export function EstimateChangeOrderPaper({ document }: { document: EstimateChangeOrderDocument }) {
  const id = useId();
  return <article aria-label={c.document}
    className="letter-paper mx-auto grid w-full max-w-letter min-w-0 gap-5 bg-paper p-5 text-sm text-ink sm:p-12 print:m-0 print:w-auto print:max-w-none print:p-0">
    <DocumentPaperHeader business={{ ...document.business, logoPath: null }} logo={null}
      title={c.paperTitle} number={document.number} revision={c.estimate(document.estimateNumber, document.estimateRevision)}
      missing={c.unavailableAmount} />
    <dl className="m-0 grid min-w-0 gap-4 sm:grid-cols-2 print:grid-cols-2">
      <div>
        <dt className="font-semibold text-muted">{c.preparedFor}</dt>
        <dd className="m-0 wrap-anywhere">{document.recipientName}</dd>
      </div>
      {document.validUntil && <div>
        <dt className="font-semibold text-muted">{c.validUntil}</dt>
        <dd className="m-0"><time dateTime={document.validUntil}>{estimateDate(document.validUntil)}</time></dd>
      </div>}
    </dl>
    <h2 className="m-0 text-xl font-semibold wrap-anywhere">{document.title}</h2>
    <section aria-labelledby={`${id}-scope`} className="grid min-w-0 gap-2 rounded-xl bg-canvas p-4 print:bg-paper print:p-0">
      <h3 id={`${id}-scope`} className="m-0 text-base font-semibold">{c.scope}</h3>
      <p className="m-0 whitespace-pre-wrap wrap-anywhere">{document.scope}</p>
      {document.reason && <>
        <h3 className="m-0 text-base font-semibold">{c.reason}</h3>
        <p className="m-0 whitespace-pre-wrap wrap-anywhere">{document.reason}</p>
      </>}
    </section>
    <section aria-labelledby={`${id}-items`} className="grid min-w-0 gap-2">
      <h3 id={`${id}-items`} className="m-0 text-base font-semibold">{c.lines}</h3>
      {document.lines.length ? <ul role="list" className="m-0 grid list-none gap-2 p-0">
        {document.lines.map(line => <li key={line.id}
          className="flex min-w-0 flex-wrap justify-between gap-x-4 gap-y-2 border-t border-line pt-2 break-inside-avoid">
          <div className="grid min-w-0 gap-1 wrap-anywhere">
            <strong>{c.action[line.action]}</strong>
            <span>{line.description}</span>
          </div>
          <strong><EstimateChangeOrderAmount cents={line.deltaCents} /></strong>
        </li>)}
      </ul> : <p className="m-0 text-muted">{c.noCost}</p>}
    </section>
    <dl className="m-0 grid gap-2 rounded-xl bg-canvas p-4 break-inside-avoid print:bg-paper print:p-0">
      <PaperAmount label={c.originalTotal}><MoneyText cents={document.originalTotalCents} /></PaperAmount>
      <PaperAmount label={c.agreedBefore}><MoneyText cents={document.agreedBeforeCents} /></PaperAmount>
      <PaperAmount label={c.delta}><EstimateChangeOrderAmount cents={document.deltaCents} /></PaperAmount>
      <PaperAmount label={c.proposedTotal} total><MoneyText cents={document.proposedTotalCents} /></PaperAmount>
    </dl>
  </article>;
}
