"use client";

import { useId, type ReactNode } from "react";
import { FormFeedback, MoneyText, StatusBadge } from "@salesmora/ui";
import { documentPanel } from "../../documents/document-ui";
import { EstimateChangeOrderAmount } from "../../estimates/estimate-change-orders/estimate-change-orders";
import { estimateButton, estimateInput } from "../../estimates/estimate-ui";
import {
  hasInvoiceChangeOrderSelections,
  invoiceChangeOrderReviewData as c,
  isInvoiceChangeOrderCoverage,
  isInvoiceChangeOrderReviewReady,
  type InvoiceChangeOrderCoverage,
  type InvoiceChangeOrderCoverageConfirmation,
  type InvoiceChangeOrderReviewView,
  type InvoiceDraftChangeOrderView,
} from "./invoice-change-order-review.data";

export type InvoiceChangeOrderReviewProps = {
  view: InvoiceChangeOrderReviewView;
  pending?: boolean;
  error?: string;
  onChangeCoverage?: (orderId: string, coverage: InvoiceChangeOrderCoverage | undefined) => void;
  onConfirmCoverage?: (confirmation: InvoiceChangeOrderCoverageConfirmation) => void;
  editorActions?: ReactNode;
};

const row = "flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1";
const issuedDisposition = {
  included: c.includedAfterIssue,
  separate: c.separateAfterIssue,
  "after-issue": c.acceptedAfterIssue,
} as const;

function DraftActions({
  view, pending, onConfirm,
}: { view: InvoiceDraftChangeOrderView; pending: boolean; onConfirm?: InvoiceChangeOrderReviewProps["onConfirmCoverage"] }) {
  const confirmed = isInvoiceChangeOrderReviewReady(view);
  const complete = hasInvoiceChangeOrderSelections(view);
  const includedTotal = view.orders.reduce((sum, order) =>
    view.selections[order.id] === "included" ? sum + order.deltaCents : sum, 0);
  const separate = view.orders.filter(order => view.selections[order.id] === "separate").length;
  const staleChanges = view.confirmation && view.confirmation.acceptedSetVersion !== view.acceptedSetVersion;
  const staleDraft = view.confirmation && view.confirmation.draftVersion !== view.draftVersion;
  const notice = staleChanges ? c.staleChanges : staleDraft ? c.staleDraft : null;

  function confirm() {
    if (pending || confirmed || !complete) return;
    const selections = Object.fromEntries(view.orders.map(order => [order.id, view.selections[order.id]]));
    onConfirm?.({ draftVersion: view.draftVersion, acceptedSetVersion: view.acceptedSetVersion, selections });
  }

  return <>
    {notice && <FormFeedback kind="error" message={notice} />}
    {complete && !confirmed && <>
      <p className="m-0 text-sm text-muted">{c.selectedAmount} <strong><EstimateChangeOrderAmount cents={includedTotal} /></strong></p>
      {view.originalTotalCents + includedTotal !== view.invoiceTotalCents && <p className="m-0 text-sm text-muted">{c.mismatch}</p>}
    </>}
    {!complete && <p className="m-0 text-sm text-muted">{c.required}</p>}
    {onConfirm && <button type="button" className={`${estimateButton} justify-self-start`}
      disabled={pending || confirmed || !complete} onClick={confirm}>{pending ? c.confirming : c.confirm}</button>}
    {confirmed && <p role="status" className="m-0 text-sm">{c.confirmed}{separate > 0 && <> {c.needsSeparateReview(separate)}</>}</p>}
  </>;
}

export function InvoiceChangeOrderReview({
  view, pending = false, error, onChangeCoverage, onConfirmCoverage, editorActions,
}: InvoiceChangeOrderReviewProps) {
  const id = useId();
  const needsReview = view.kind === "issued" && view.orders.some(order => order.disposition !== "included");

  return <section aria-labelledby={id} aria-busy={pending} className={`${documentPanel} grid gap-4 print:hidden`}>
    <h2 id={id} className="m-0 text-lg font-semibold">{c.title}</h2>
    {needsReview && <div><StatusBadge label={c.needsReview} tone="warning" dot /></div>}
    <dl className="m-0 grid gap-2 rounded-xl bg-canvas p-4 text-sm">
      {view.kind === "conversion" ? <>
        <div className={row}><dt className="text-muted">{c.original}</dt>
          <dd className="m-0 font-semibold"><MoneyText cents={view.originalTotalCents} /></dd></div>
        <div className={row}><dt className="text-muted">{c.acceptedChanges}</dt>
          <dd className="m-0 font-semibold"><EstimateChangeOrderAmount cents={view.acceptedDeltaCents} /></dd></div>
      </> : <div className={row}><dt className="text-muted">{view.kind === "issued" ? c.issuedAmount : c.draftAmount}</dt>
        <dd className="m-0 font-semibold">{view.invoiceTotalCents === null ? "—" : <MoneyText cents={view.invoiceTotalCents} />}</dd></div>}
      {(view.kind !== "editor" || view.invoiceTotalCents !== view.agreedTotalCents) && <div className={row}><dt className="text-muted">{c.agreed}</dt>
        <dd className="m-0 font-semibold"><MoneyText cents={view.agreedTotalCents} /></dd></div>}
      {view.kind === "issued" && view.recordedPaymentCents !== undefined && <div className={row}>
        <dt className="text-muted">{c.paymentAmount}</dt>
        <dd className="m-0 font-semibold"><MoneyText cents={view.recordedPaymentCents} /></dd>
      </div>}
    </dl>

    {view.kind === "conversion" && <p className="m-0 text-sm text-muted">{c.conversionHint}</p>}
    {view.kind === "draft" && view.orders.length > 0 && <p className="m-0 text-sm text-muted">{c.draftHint}</p>}
    {needsReview && <p className="m-0 text-sm text-muted">{c.issuedHint}</p>}
    {view.orders.length ? <ul role="list" className="m-0 grid min-w-0 list-none gap-3 p-0">
      {view.orders.map((order, index) => {
        const disposition = view.kind === "issued" ? view.orders[index]?.disposition : undefined;
        return <li key={order.id} className="grid min-w-0 gap-2 border-t border-line pt-3">
          <div className={row}>
            <h3 className="m-0 text-sm font-semibold wrap-anywhere">{order.number}</h3>
            <strong className="text-sm"><EstimateChangeOrderAmount cents={order.deltaCents} /></strong>
          </div>
          <p className="m-0 text-sm text-muted wrap-anywhere">{order.title}</p>
          {disposition && <p className="m-0 text-sm font-semibold wrap-anywhere">{issuedDisposition[disposition]}</p>}
          {view.kind === "draft" && <div className="grid min-w-0 gap-1">
            <label htmlFor={`${id}-coverage-${index}`} className="text-sm font-semibold">{c.coverage} · {order.number}</label>
            <select id={`${id}-coverage-${index}`} className={estimateInput} value={view.selections[order.id] ?? ""}
              disabled={pending || !onChangeCoverage} onChange={event => {
                const value = event.target.value;
                onChangeCoverage?.(order.id, isInvoiceChangeOrderCoverage(value) ? value : undefined);
              }}>
              <option value="">{c.choose}</option>
              <option value="included">{c.included}</option>
              <option value="separate">{c.separate}</option>
            </select>
          </div>}
        </li>;
      })}
    </ul> : <p className="m-0 text-sm text-muted">{c.noOrders}</p>}
    {error && <FormFeedback kind="error" message={error} />}
    {editorActions}
    {view.kind === "draft" && view.orders.length > 0 && <DraftActions view={view} pending={pending} onConfirm={onConfirmCoverage} />}
  </section>;
}
