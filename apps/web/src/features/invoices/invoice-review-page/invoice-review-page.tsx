"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { estimatePaymentLinkSchema, type InvoiceCustomerResponse, type InvoicePaymentRead } from "@salesmora/contracts";
import { invoiceBusinessProfileIssue } from "@salesmora/domain";
import { FormFeedback, ProgressSteps, StatusBadge } from "@salesmora/ui";
import { DocumentPaymentOption } from "../../documents/document-payment-option/document-payment-option";
import { invoicePaymentOptionData } from "../invoice-payment-option/invoice-payment-option.data";
import { documentPanel } from "../../documents/document-ui";
import { DocumentPaymentChoices } from "../../documents/document-square-payment/document-square-payment";
import { estimatePaperDate } from "../../estimates/estimate-preview-paper/estimate-preview-paper.preview";
import { estimateButton, estimateDate } from "../../estimates/estimate-ui";
import { InvoiceDeliveryReview, type InvoiceDeliveryReviewProps, type InvoiceDeliveryReviewState } from "../invoice-delivery-review/invoice-delivery-review";
import { InvoicePaper } from "../invoice-paper/invoice-paper";
import { isInvoicePaperLogoPath, reviewInvoicePaper, type InvoicePaperSource } from "../invoice-paper/invoice-paper.preview";
import { invoiceReviewPageData as c } from "./invoice-review-page.data";
import { InvoiceCustomerResponse as InvoiceResponseControls, type InvoiceCustomerDecision } from "../invoice-customer-response/invoice-customer-response";
import { EstimateActionsMenu, type EstimateMenuItem } from "../../estimates/estimate-row-menu/estimate-row-menu";
import { invoicePreviewPageData as previewCopy } from "../invoice-preview-page/invoice-preview-page.data";
import { invoicePaymentRecordingCopy as paymentCopy } from "../invoice-payment-recording/invoice-payment-recording.data";
import { InvoiceChangeOrderReview, type InvoiceChangeOrderReviewProps } from "../invoice-change-order-review/invoice-change-order-review";
import {
  isInvoiceChangeOrderReviewReady,
  type InvoiceDraftChangeOrderView,
  type InvoiceIssuedChangeOrderView,
} from "../invoice-change-order-review/invoice-change-order-review.data";

type ReviewState =
  | { kind: "loading" | "unavailable" | "error" }
  | { kind: "incomplete"; issues: string[] }
  | { kind: "draft"; source: Extract<InvoicePaperSource, { state: "draft" }> }
  | { kind: "issued"; source: Extract<InvoicePaperSource, { state: "issued" }>; delivery: Extract<InvoiceDeliveryReviewState, { kind: "issued" }>["delivery"] };

export type InvoiceReviewPageProps = Omit<InvoiceDeliveryReviewProps, "state"> & {
  state: ReviewState;
  invoiceId?: string;
  customerResponse?: InvoiceCustomerResponse | null;
  canRecordResponse?: boolean;
  responsePending?: boolean;
  responseError?: string;
  responseRecordedBy?: { source: "customer" | "staff"; name: string | null } | null;
  onRespond?: (request: InvoiceCustomerDecision) => void | Promise<void>;
  onBack?: () => void;
  backLabel?: string;
  onLogoLoad?: (path: string) => void;
  onLogoError?: (path: string) => void;
  onPreview?: () => void;
  previewDisabled?: boolean;
  onVoid?: () => void;
  quickBooksExport?: ReactNode;
  businessSettingsHref?: string;
  payment?: { href: string; status?: InvoicePaymentRead["status"]; canManage: boolean };
  changeOrderReview?: Omit<InvoiceChangeOrderReviewProps, "view"> & {
    view: InvoiceDraftChangeOrderView | InvoiceIssuedChangeOrderView;
  };
  manualPaymentLink?: string;
  onManualPaymentLinkChange?: (value: string) => void;
  squareCheckoutSelected?: boolean;
  onSquareCheckoutChange?: (selected: boolean) => void;
  squareCheckoutStatus?: "queued" | "ready" | "failed" | "cancelled";
};

/** The host authorizes and binds the reviewed version; this page only adds presentation checks. */
export function InvoiceReviewPage({
  state, invoiceId, customerResponse, canRecordResponse = false, responsePending = false, responseError, responseRecordedBy, onRespond,
  onBack, backLabel, onLogoLoad, onLogoError, onPreview, previewDisabled = false, onVoid, quickBooksExport, changeOrderReview,
  businessSettingsHref = "/settings/estimates", payment,
  manualPaymentLink, onManualPaymentLinkChange, squareCheckoutSelected, onSquareCheckoutChange, squareCheckoutStatus, ...delivery
}: InvoiceReviewPageProps) {
  const ready = state.kind === "draft" || state.kind === "issued";
  const coverageReady = state.kind !== "draft" || !changeOrderReview || (
    changeOrderReview.view.kind === "draft" && !changeOrderReview.pending && isInvoiceChangeOrderReviewReady(changeOrderReview.view)
  );
  const paymentLink = state.kind === "draft" ? (manualPaymentLink ?? state.source.content.paymentLink ?? "") : "";
  const source = ready ? state.kind === "draft" ? { ...state.source, content: {
    ...state.source.content, paymentLink: squareCheckoutSelected ? undefined : paymentLink.trim(),
  } } : state.source : null;
  const paper = source && reviewInvoicePaper(source);
  const content = source && source.content;
  const paperReady = !!paper && !!content
    && paper.calculation.items.subtotalCents !== null && paper.calculation.totalCents !== null
    && paper.calculation.items.error === null
    && Array.from({ length: content.items.length }, (_, index) => {
      const line = paper.calculation.items.items[index];
      return !!line && Object.keys(line.errors).length === 0;
    }).every(Boolean)
    && estimatePaymentLinkSchema.safeParse(content.paymentLink ?? "").success
    && (content.business.logoPath === null || isInvoicePaperLogoPath(content.business.logoPath))
    && (!content.issueDate || !!estimatePaperDate(content.issueDate))
    && (!content.dueDate || !!estimatePaperDate(content.dueDate));
  const deliveryState: InvoiceDeliveryReviewState = state.kind === "draft" ? { kind: "draft" }
    : state.kind === "issued" ? { kind: "issued", delivery: state.delivery }
      : state.kind === "error" || state.kind === "incomplete" ? { kind: "error", message: c.failed } : { kind: state.kind };
  const reviewHint = delivery.reviewReady && paperReady && !coverageReady && changeOrderReview?.view.kind === "draft"
    ? changeOrderReview.onConfirmCoverage ? c.confirmChangeOrderCoverage : c.changeOrderCoveragePermission
    : delivery.reviewHint;
  const actions: EstimateMenuItem[] = [];
  if (onPreview) actions.push({ id: "preview", label: previewCopy.preview, onSelect: onPreview,
    disabled: previewDisabled || (!ready && state.kind !== "incomplete") });
  if (state.kind === "issued" && onVoid) actions.push({ id: "void", label: previewCopy.void, destructive: true, onSelect: onVoid });
  return <div className="grid min-w-0 gap-6">
    <header className="flex min-w-0 items-start justify-between gap-4 print:hidden">
      <div className="grid min-w-0 gap-2">
        <h1 className="m-0 text-heading font-semibold text-ink">{state.kind === "issued" ? c.issuedTitle : c.title}</h1>
        <p className="m-0 text-base leading-6 text-muted">{state.kind === "issued" ? c.issuedDescription : c.description}</p>
      </div>
      <EstimateActionsMenu name={content?.name || c.customerInvoice} items={actions} disabled={delivery.pending} />
    </header>
    <div className="print:hidden"><ProgressSteps steps={c.steps}
      currentStep={state.kind === "issued" ? "send" : "review"} ariaLabel={c.progress} /></div>
    {!ready ? <div className={`${documentPanel} print:hidden`}>
      {state.kind === "loading" ? <p role="status" className="m-0">{c.loading}</p>
        : state.kind === "incomplete" ? <><p role="alert" className="m-0 font-semibold">{c.incomplete}</p>
          <ul>{state.issues.map((issue, index) => <li key={`${index}:${issue}`}>
            {issue}{issue === invoiceBusinessProfileIssue && <> <Link href={businessSettingsHref}
              className="text-primary underline focus-visible:focus-ring">{c.openBusinessSettings}</Link></>}
          </li>)}</ul></>
        : <><FormFeedback kind="error" message={state.kind === "error" ? c.failed : c.unavailable} />
          {state.kind === "error" && delivery.onRetry && <button type="button" className={`${estimateButton} mt-4`}
            disabled={delivery.pending} onClick={delivery.onRetry}>{c.retry}</button>}</>}
    </div> : <div className="grid min-w-0 gap-6 lg:grid-cols-3 print:block">
      <div className="grid min-w-0 content-start gap-4 lg:col-span-2 print:block">
        <section className={`${documentPanel} grid gap-2 print:hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="m-0 text-lg font-semibold">{c.customerInvoice}</h2>
            <StatusBadge label={state.kind === "draft" ? c.draft : state.kind === "issued" && state.source.amounts.totalCents === 0 ? c.issuedNoPayment : c.issued}
              tone={state.kind === "draft" ? "neutral" : "info"} />
          </div>
          <p className="m-0 text-sm leading-6 text-muted">{c.paperHint}</p>
        </section>
        {source && <InvoicePaper source={source} onLogoLoad={onLogoLoad} onLogoError={onLogoError} />}
      </div>
      <div className="grid min-w-0 content-start gap-4 print:hidden">
        {state.kind === "issued" && payment && <section className={`${documentPanel} grid gap-3`} aria-label={c.paymentTitle}>
          <div className="flex items-center gap-2">
            <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
              <h2 className="m-0 text-lg font-semibold">{c.paymentTitle}</h2>
              {payment.status && <StatusBadge label={paymentCopy[payment.status]}
                tone={payment.status === "paid" ? "success" : payment.status === "overdue" ? "warning" : "neutral"} />}
            </div>
            {payment.status !== "noPaymentRequired" && <Link className={`${estimateButton} ml-auto min-w-0 text-center`} href={payment.href}>
              {payment.canManage && (payment.status === "unpaid" || payment.status === "overdue")
                ? paymentCopy.recordPayment : c.viewPayment}
            </Link>}
          </div>
          {!payment.status && <p className="m-0 text-sm text-muted">{c.paymentUnavailable}</p>}
        </section>}
        {state.kind === "issued" && customerResponse && <section className={`${documentPanel} grid gap-2`} aria-label={c.responseTitle}>
          <InvoiceResponseControls audience="staff" invoiceId={invoiceId ?? ""}
            invoiceNumber={state.source.number} totalCents={state.source.amounts.totalCents}
            status={customerResponse.status} canRespond={!!invoiceId && canRecordResponse && paperReady}
            pending={responsePending || delivery.pending} error={responseError} onRespond={onRespond} />
          {responseRecordedBy && <p className="m-0 text-sm leading-6 text-muted">
            {responseRecordedBy.source === "staff" ? c.recordedByStaff(responseRecordedBy.name ?? "") : c.recordedByCustomer}
          </p>}
          {customerResponse.respondedAt && <time className="text-sm text-muted" dateTime={customerResponse.respondedAt}>
            {estimateDate(customerResponse.respondedAt)}
          </time>}
          {customerResponse.reason && <p className="m-0 whitespace-pre-wrap wrap-anywhere text-sm">{customerResponse.reason}</p>}
        </section>}
        {state.kind === "issued" && quickBooksExport}
        {state.kind === "draft" && onManualPaymentLinkChange && <DocumentPaymentOption standardPanel
          value={paymentLink} copy={{ ...invoicePaymentOptionData, title: c.square.title, hint: c.square.linkHint }}
          canEdit showErrors showCustomerCallout={false}
          pending={delivery.pending || !delivery.reviewReady} onChange={onManualPaymentLinkChange}
          hideLinkField={!!squareCheckoutSelected}
          methodChoice={onSquareCheckoutChange && <DocumentPaymentChoices manualLabel={c.square.pasteLink} squareLabel={c.square.option}
            selected={squareCheckoutSelected} disabled={delivery.pending || !delivery.reviewReady} onChange={onSquareCheckoutChange} />} />}
        {state.kind === "issued" && squareCheckoutStatus && <section className={`${documentPanel} grid min-w-0 gap-4`} aria-label={c.square.title}>
          <h2 className="m-0 text-lg font-semibold">{c.square.title}</h2>
          <p className="m-0 text-sm" role="status">{c.square.statuses[squareCheckoutStatus]}</p>
        </section>}
        {changeOrderReview && changeOrderReview.view.kind === state.kind && <InvoiceChangeOrderReview {...changeOrderReview} />}
        <InvoiceDeliveryReview {...delivery} state={deliveryState} reviewHint={reviewHint}
          reviewReady={delivery.reviewReady && paperReady && coverageReady} />
        <section className={`${documentPanel} grid gap-2`}>
          <h2 className="m-0 text-lg font-semibold">{c.before}</h2>
          <p className="m-0 text-sm leading-6 text-muted">{c.beforeHint}</p>
          {state.kind === "issued" && delivery.canCreateLink && <p className="m-0 text-sm leading-6 text-muted">{c.publicLinkPolicy}</p>}
        </section>
      </div>
    </div>}
    {onBack && <div className="print:hidden"><button type="button" className={estimateButton} disabled={delivery.pending}
      onClick={onBack}>{backLabel ?? c.back}</button></div>}
  </div>;
}
