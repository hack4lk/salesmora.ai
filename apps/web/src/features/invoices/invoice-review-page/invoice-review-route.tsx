"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  estimatePaymentLinkSchema, invoiceDeliveryQueueResultSchema, invoiceDeliveryReadSchema, invoiceDeliveryRequestSchema,
  invoiceIssuanceResolutionSchema, invoiceIssuanceResultSchema, invoiceIssuedStaffReadSchema,
  invoicePaymentReadSchema, invoicePublicLinkResultSchema, invoiceStaffIssuanceReviewSchema, type InvoicePaymentRead, type PendingInvoiceIssuance,
  invoiceStaffDecisionRequestSchema, invoiceStaffDecisionReviewSchema,
  confirmInvoiceChangeOrderCoverageSchema, invoiceChangeOrderConfirmationSchema,
} from "@salesmora/contracts";
import { FormFeedback } from "@salesmora/ui";
import { apiRequest, ApiRequestError } from "../../api/api-request";
import { documentPanel } from "../../documents/document-ui";
import { estimateButton } from "../../estimates/estimate-ui";
import { invoiceChangeOrderReviewPath, readInvoiceChangeOrderReview } from "../invoice-change-order-review/invoice-change-order-review.api";
import {
  invoiceChangeOrderReviewData as coverageCopy, isInvoiceChangeOrderReviewReady,
  type InvoiceChangeOrderCoverageConfirmation, type InvoiceChangeOrderSelections,
} from "../invoice-change-order-review/invoice-change-order-review.data";
import type { InvoiceRecoveryIdentity } from "../invoice-draft-editor/invoice-draft-recovery";
import { invoiceDeliveryReviewData as deliveryCopy } from "../invoice-delivery-review/invoice-delivery-review.data";
import { reviewInvoicePaper } from "../invoice-paper/invoice-paper.preview";
import { readPendingIssuance, removePendingIssuance, savePendingIssuance, subscribeToIssuanceRecovery } from "./invoice-issuance-recovery";
import { InvoiceQuickBooksExport } from "../invoice-quickbooks-export/invoice-quickbooks-export";
import { InvoiceReviewPage, type InvoiceReviewPageProps } from "./invoice-review-page";
import { invoiceReviewPageData as c } from "./invoice-review-page.data";
import type { InvoiceCustomerDecision } from "../invoice-customer-response/invoice-customer-response";

type Review = ReturnType<typeof invoiceStaffIssuanceReviewSchema.parse>;
type Issued = ReturnType<typeof invoiceIssuedStaffReadSchema.parse>;
type Phase =
  | { kind: "loading" | "unavailable" | "error" }
  | { kind: "review"; review: Review }
  | { kind: "issued"; issued: Issued };

type Props = { identity: InvoiceRecoveryIdentity; invoiceId: string; onBack: () => void; onList: () => void; onVoid?: () => void; onPreview?: () => void; canExportQuickBooks?: boolean };

export function InvoiceReviewRoute(props: Props) {
  return <ReviewRoute key={JSON.stringify([props.identity.userId, props.identity.workspaceId, props.invoiceId])} {...props} />;
}

function ReviewRoute({ identity, invoiceId, onBack, onList, onVoid, onPreview, canExportQuickBooks }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [recovery, setRecovery] = useState<PendingInvoiceIssuance | null | undefined>(undefined);
  const [storageError, setStorageError] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [linkMessage, setLinkMessage] = useState("");
  const [deliveryRead, setDeliveryRead] = useState<ReturnType<typeof invoiceDeliveryReadSchema.parse> | null>(null);
  const [responseRead, setResponseRead] = useState<ReturnType<typeof invoiceStaffDecisionReviewSchema.parse> | null>(null);
  const [paymentRead, setPaymentRead] = useState<InvoicePaymentRead>();
  const [billing, setBilling] = useState<Awaited<ReturnType<typeof readInvoiceChangeOrderReview>>>();
  const [coverageEdits, setCoverageEdits] = useState<{ binding: string; selections: InvoiceChangeOrderSelections }>();
  const [coverageError, setCoverageError] = useState("");
  const coverageAttempt = useRef<{ binding: string; id: string } | undefined>(undefined);
  const [email, setEmail] = useState("");
  const [squareRevision, setSquareRevision] = useState<string>();
  const [linkEdit, setLinkEdit] = useState<{ reviewHash: string; value: string }>();
  const [logoLoaded, setLogoLoaded] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState<string | null>(null);
  const inFlight = useRef(false), mounted = useRef(false), sequence = useRef(0), recoverySequence = useRef(0);
  const base = `/api/invoices/${encodeURIComponent(invoiceId)}`;
  const workspace = encodeURIComponent(identity.workspaceId);

  const refreshRecovery = useCallback(async () => {
    const current = ++recoverySequence.current;
    try {
      const record = await readPendingIssuance({ userId: identity.userId, workspaceId: identity.workspaceId }, invoiceId);
      if (mounted.current && current === recoverySequence.current) { setRecovery(record); setStorageError(false); }
      return record;
    } catch (error) {
      if (mounted.current && current === recoverySequence.current) { setRecovery(undefined); setStorageError(true); }
      throw error;
    }
  }, [identity.userId, identity.workspaceId, invoiceId]);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const delivery = await apiRequest(`${base}/delivery?workspace=${workspace}`, {
        parse: raw => invoiceDeliveryReadSchema.parse(raw), failureMessage: c.failed,
      });
      if (delivery.invoiceId !== invoiceId) throw new Error(c.failed);
      let next: Phase;
      try {
        const review = await apiRequest(`${base}/review?workspace=${workspace}`, {
          parse: raw => invoiceStaffIssuanceReviewSchema.parse(raw), failureMessage: c.failed,
        });
        if (review.workspaceId !== identity.workspaceId || review.invoiceId !== invoiceId) throw new Error(c.failed);
        if (!review.paper && review.issues.length === 0) throw new Error(c.failed);
        if (review.paper && !reviewInvoicePaper({ state: "issued", number: "review",
          content: review.paper.content, amounts: review.paper.amounts })) throw new Error(c.failed);
        next = { kind: "review", review };
      } catch (error) {
        if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
        const issued = await apiRequest(`${base}/issued?workspace=${workspace}`, {
          parse: raw => invoiceIssuedStaffReadSchema.parse(raw), failureMessage: c.failed,
        });
        if (issued.invoiceId !== invoiceId || !reviewInvoicePaper({
          state: "issued", number: issued.paper.content.number, content: issued.paper.content, amounts: issued.paper.amounts,
        })) throw new Error(c.failed);
        next = { kind: "issued", issued };
      }
      const [customerResponse, coverage, payment] = await Promise.all([
        next.kind === "issued" ? apiRequest(`${base}/response?workspace=${workspace}`, {
          parse: raw => invoiceStaffDecisionReviewSchema.parse(raw), failureMessage: c.responseFailed,
        }) : null,
        readInvoiceChangeOrderReview(identity.workspaceId, invoiceId).catch(() => undefined),
        next.kind === "issued" ? apiRequest(`${base}/payment?workspace=${workspace}`, {
          parse: raw => invoicePaymentReadSchema.parse(raw), failureMessage: c.paymentUnavailable,
        }).catch(() => undefined) : undefined,
      ]);
      if (customerResponse && next.kind === "issued" && (customerResponse.invoiceId !== invoiceId ||
          customerResponse.snapshotHash !== next.issued.snapshotHash)) throw new Error(c.responseFailed);
      if (mounted.current && current === sequence.current) {
        setResponseRead(customerResponse);
        setDeliveryRead(delivery);
        setPaymentRead(next.kind === "issued" && payment?.workspaceId === identity.workspaceId &&
          payment.invoiceId === invoiceId && payment.snapshotHash === next.issued.snapshotHash ? payment : undefined);
        setBilling(coverage === null || (next.kind === "issued" ? coverage?.kind === "issued"
          : coverage?.kind === "draft" && coverage.draftVersion === next.review.version) ? coverage : undefined);
        const draftEmail = next.kind === "review" ? next.review.paper?.content.recipientEmail ?? "" : "";
        const issuedEmail = next.kind === "issued" ? next.issued.paper.content.recipientEmail : "";
        setEmail(delivery.recipientEmail ?? (draftEmail || issuedEmail));
        setPhase(next);
      }
    } catch (error) {
      if (mounted.current && current === sequence.current) setPhase({
        kind: error instanceof ApiRequestError && error.status === 404 ? "unavailable" : "error",
      });
    }
  }, [base, workspace, identity.workspaceId, invoiceId]);

  useEffect(() => {
    mounted.current = true;
    void refreshRecovery().catch(() => {});
    const timer = window.setTimeout(() => void load(), 0);
    const requestSequence = sequence, storageSequence = recoverySequence;
    const unsubscribe = subscribeToIssuanceRecovery(() => {
      void refreshRecovery().then(record => { if (!record && !inFlight.current) void load(); }).catch(() => {});
    });
    return () => { window.clearTimeout(timer); mounted.current = false; requestSequence.current++; storageSequence.current++; unsubscribe(); };
  }, [load, refreshRecovery]);

  async function resolve() {
    if (!recovery || inFlight.current) return;
    inFlight.current = true; setPending(true); setMessage("");
    try {
      const outcome = await apiRequest(`${base}/issuance-resolution`, {
        method: "POST", body: { ...recovery.input, actorId: recovery.userId },
        parse: raw => invoiceIssuanceResolutionSchema.parse(raw), failureMessage: c.recoveryFailed,
      });
      if (outcome.state === "issued" && outcome.result.invoiceId !== invoiceId) throw new Error(c.recoveryFailed);
      try { await removePendingIssuance(recovery); }
      catch { setMessage(c.cleanupFailed); return; }
      await refreshRecovery();
      setMessage(outcome.state === "cancelled" ? c.cancelled : "");
      await load();
    } catch { setMessage(c.recoveryFailed); }
    finally { inFlight.current = false; if (mounted.current) setPending(false); }
  }

  async function queueDelivery(snapshotHash: string, recipientEmail: string) {
    try {
      const request = invoiceDeliveryRequestSchema.parse({
        workspaceId: identity.workspaceId,
        invoiceId,
        expectedSnapshotHash: snapshotHash,
        recipientEmail,
        submissionId: crypto.randomUUID(),
      });
      await apiRequest(`${base}/delivery`, {
        method: "POST",
        body: { ...request, actorId: identity.userId },
        parse: raw => invoiceDeliveryQueueResultSchema.parse(raw),
        failureMessage: deliveryCopy.sendFailed,
      });
      setMessage(deliveryCopy.sendQueued);
    } catch {
      setMessage(deliveryCopy.sendUncertain);
    }
    await load();
  }

  async function requestPublicLink() {
    await apiRequest(`${base}/public-link`, {
      method: "POST",
      body: { workspaceId: identity.workspaceId, invoiceId },
      parse: raw => invoicePublicLinkResultSchema.parse(raw),
      failureMessage: deliveryCopy.linkCreateFailed,
    });
  }

  async function createPublicLink() {
    if (phase.kind !== "issued" || !deliveryRead?.canCreateLink || deliveryRead.publicLinkPath ||
        inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setMessage("");
    setLinkMessage("");
    try {
      await requestPublicLink();
      if (mounted.current) setLinkMessage(deliveryCopy.linkReady);
    } catch {
      if (mounted.current) setMessage(deliveryCopy.linkCreateFailed);
    }
    await load();
    inFlight.current = false;
    if (mounted.current) setPending(false);
  }

  async function copyPublicLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
      if (mounted.current) setLinkMessage(deliveryCopy.linkCopied);
    } catch {
      if (mounted.current) setLinkMessage(deliveryCopy.copyFailed);
    }
  }

  async function recordResponse(decision: InvoiceCustomerDecision) {
    if (phase.kind !== "issued" || !responseRead?.canRecordResponse || inFlight.current) throw new Error(c.responseFailed);
    const snapshotHash = phase.issued.snapshotHash;
    inFlight.current = true;
    setPending(true);
    setMessage("");
    try {
      const input = invoiceStaffDecisionRequestSchema.parse({
        workspaceId: identity.workspaceId, invoiceId, expectedSnapshotHash: snapshotHash, ...decision,
      });
      const result = await apiRequest(`${base}/response`, {
        method: "POST", body: { ...input, actorId: identity.userId },
        parse: raw => invoiceStaffDecisionReviewSchema.parse(raw), failureMessage: c.responseFailed,
      });
      if (result.invoiceId !== invoiceId || result.snapshotHash !== snapshotHash ||
          result.customerResponse.status !== decision.decision) throw new Error(c.responseFailed);
      if (mounted.current) setResponseRead(result);
    } catch (error) {
      if (error instanceof ApiRequestError && [404, 409, 422].includes(error.status)) await load();
      throw error;
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  async function issue(recipientEmail?: string) {
    if (phase.kind !== "review" || !phase.review.paper || !phase.review.reviewHash ||
        !phase.review.canIssue || !coverageReady || (!squareRevision && !estimatePaymentLinkSchema.safeParse(reviewPaymentLink?.trim() ?? "").success) || inFlight.current || storageError || recovery !== null ||
        (phase.review.paper.content.business.logoPath !== null && logoLoaded !== phase.review.paper.content.business.logoPath)) return;
    if (squareRevision && squareRevision !== phase.review.squareCheckoutRevision) {
      setMessage(c.square.locationChanged);
      return;
    }
    inFlight.current = true; setPending(true); setMessage("");
    const submission: PendingInvoiceIssuance = { userId: identity.userId, input: {
      workspaceId: identity.workspaceId, invoiceId, expectedVersion: phase.review.version,
      reviewHash: phase.review.reviewHash, submissionId: crypto.randomUUID(),
      ...(draftBilling?.confirmation && { coverageConfirmationId: draftBilling.confirmation.id }),
      ...(squareRevision ? { squareCheckout: squareRevision }
        : reviewPaymentLink !== undefined ? { paymentLink: reviewPaymentLink.trim() } : {}),
    } };
    try {
      try { await savePendingIssuance(submission); }
      catch {
        try {
          const existing = await refreshRecovery();
          if (mounted.current) setMessage(existing ? c.recoveryPending : c.storageFailed);
        } catch { if (mounted.current) setMessage(c.storageFailed); }
        return;
      }
      if (!mounted.current) return;
      setRecovery(submission);
      try {
        const result = await apiRequest(`${base}/issue`, {
          method: "POST", body: { ...submission.input, actorId: submission.userId },
          parse: raw => invoiceIssuanceResultSchema.parse(raw), failureMessage: c.issueFailed,
        });
        if (result.invoiceId !== invoiceId) throw new Error(c.issueFailed);
        try { await removePendingIssuance(submission); }
        catch { setMessage(c.cleanupFailed); return; }
        await refreshRecovery();
        if (recipientEmail) await queueDelivery(result.snapshotHash, recipientEmail);
        else {
          if (deliveryRead?.canCreateLink) {
            try {
              await requestPublicLink();
              if (mounted.current) setLinkMessage(deliveryCopy.linkReady);
            } catch {
              if (mounted.current) setMessage(deliveryCopy.linkCreateFailed);
            }
          }
          await load();
        }
      } catch { setMessage(c.issueFailed); }
    } finally { inFlight.current = false; if (mounted.current) setPending(false); }
  }

  async function send(recipientEmail: string) {
    if (phase.kind === "review") {
      await issue(recipientEmail);
      return;
    }
    if (phase.kind !== "issued" || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setMessage("");
    try {
      await queueDelivery(phase.issued.snapshotHash, recipientEmail);
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  const squarePending = phase.kind === "issued" && phase.issued.squareCheckoutStatus === "queued";
  useEffect(() => {
    if (!squarePending) return;
    const timer = setInterval(() => { if (!inFlight.current) void load(); }, 5000);
    return () => clearInterval(timer);
  }, [squarePending, load]);
  const availableSquareRevision = phase.kind === "review" ? phase.review.squareCheckoutRevision : undefined;
  const reviewHash = phase.kind === "review" ? phase.review.reviewHash : null;
  const reviewPaymentLink = linkEdit && linkEdit.reviewHash === reviewHash ? linkEdit.value : undefined;
  const coverageBinding = billing?.kind === "draft" ? `${billing.draftVersion}:${billing.acceptedSetVersion}` : "";
  const draftBilling = billing?.kind === "draft" ? billing : null;
  const draftCoverage = draftBilling && draftBilling.invoiceTotalCents !== null ? {
    ...draftBilling, invoiceTotalCents: draftBilling.invoiceTotalCents,
    selections: coverageEdits?.binding === coverageBinding ? coverageEdits.selections : draftBilling.selections,
  } : null;
  const coverageReady = billing === null || (!!draftCoverage && isInvoiceChangeOrderReviewReady(draftCoverage));

  async function confirmCoverage(coverage: InvoiceChangeOrderCoverageConfirmation) {
    if (!draftBilling?.canConfirm || inFlight.current || recovery !== null) return;
    inFlight.current = true;
    setPending(true);
    setCoverageError("");
    try {
      const binding = JSON.stringify(coverage);
      if (coverageAttempt.current?.binding !== binding) coverageAttempt.current = { binding, id: crypto.randomUUID() };
      const input = confirmInvoiceChangeOrderCoverageSchema.parse({
        ...coverage, workspaceId: identity.workspaceId, invoiceId, submissionId: coverageAttempt.current.id,
      });
      const confirmation = await apiRequest(invoiceChangeOrderReviewPath(invoiceId), {
        method: "POST", body: { ...input, actorId: identity.userId },
        parse: invoiceChangeOrderConfirmationSchema.parse, failureMessage: coverageCopy.confirmFailed,
      });
      coverageAttempt.current = undefined;
      if (mounted.current) {
        setCoverageEdits(undefined);
        setBilling({ ...draftBilling, selections: confirmation.selections, confirmation });
      }
    } catch (error) {
      if (mounted.current) setCoverageError(error instanceof Error ? error.message : coverageCopy.confirmFailed);
      if (error instanceof ApiRequestError && error.status === 409) await load();
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  }

  let state: InvoiceReviewPageProps["state"];
  if (phase.kind === "review") {
    state = phase.review.paper ? { kind: "draft", source: { state: "draft", content: phase.review.paper.content } }
      : { kind: "incomplete", issues: phase.review.issues };
  } else if (phase.kind === "issued") {
    state = { kind: "issued", source: { state: "issued", number: phase.issued.paper.content.number,
      content: phase.issued.paper.content, amounts: phase.issued.paper.amounts },
      delivery: deliveryRead?.delivery.state ?? "not-sent" };
  } else state = { kind: phase.kind };
  const logo = phase.kind === "review" ? phase.review.paper?.content.business.logoPath : null;
  const reviewReady = phase.kind === "issued" || (phase.kind === "review" && !!phase.review.paper &&
    recovery === null && !storageError && (!logo || (logoLoaded === logo && logoFailed !== logo)));
  const publicLinkPath = deliveryRead?.publicLinkPath;
  const customerLink = publicLinkPath && typeof window !== "undefined"
    ? new URL(publicLinkPath, window.location.origin).href
    : null;
  return <div className="grid gap-4">
    {(phase.kind === "review" || phase.kind === "issued") && billing === undefined &&
      <div className="grid justify-items-start gap-2">
        <FormFeedback kind="error" message={coverageCopy.loadFailed} />
        <button type="button" className={estimateButton} disabled={pending} onClick={() => { void load(); }}>{c.retry}</button>
      </div>}
    {(recovery || recovery === undefined || storageError || message || (logo && logoLoaded !== logo)) &&
      <section className={`${documentPanel} grid gap-3 print:hidden`} aria-label="Invoice action status">
        {storageError && <><FormFeedback kind="error" message={c.storageFailed} />
          <button type="button" className={`${estimateButton} w-fit`} disabled={pending}
            onClick={() => { void refreshRecovery().catch(() => {}); }}>{c.retry}</button></>}
        {!storageError && recovery === undefined && <p role="status" className="m-0">{c.loading}</p>}
        {recovery && <><p className="m-0">{c.recoveryPending}</p>
          <button type="button" className={`${estimateButton} w-fit`} disabled={pending} onClick={() => void resolve()}>{c.resolve}</button></>}
        {logo && logoLoaded !== logo && (logoFailed === logo ? <><FormFeedback kind="error" message={c.logoFailed} />
          <button type="button" className={`${estimateButton} w-fit`} disabled={pending} onClick={() => {
            setPhase({ kind: "loading" }); setLogoLoaded(null); setLogoFailed(null); void load();
          }}>{c.retry}</button></>
          : <p role="status" className="m-0">{c.logoLoading}</p>)}
        {message && <p role="alert" className="m-0">{message}</p>}
      </section>}
    <InvoiceReviewPage state={state} invoiceId={invoiceId} email={email}
      businessSettingsHref={`/settings/estimates?workspace=${workspace}`}
      payment={phase.kind === "issued" ? {
        href: `/invoices/${encodeURIComponent(invoiceId)}/payment?workspace=${workspace}`,
        status: paymentRead?.status,
        canManage: paymentRead?.canManagePayments ?? false,
      } : undefined}
      changeOrderReview={draftCoverage ? {
        view: draftCoverage, pending, error: coverageError,
        onChangeCoverage: draftBilling?.canConfirm && recovery === null ? (orderId, value) => {
          setCoverageError("");
          setCoverageEdits({ binding: coverageBinding, selections: { ...draftCoverage.selections, [orderId]: value } });
        } : undefined,
        onConfirmCoverage: draftBilling?.canConfirm && recovery === null ? value => { void confirmCoverage(value); } : undefined,
      } : billing?.kind === "issued" ? { view: billing } : undefined}
      manualPaymentLink={reviewPaymentLink}
      onManualPaymentLinkChange={phase.kind === "review" && phase.review.canIssue && reviewHash
        ? value => setLinkEdit({ reviewHash, value }) : undefined}
      squareCheckoutSelected={!!squareRevision}
      onSquareCheckoutChange={availableSquareRevision || squareRevision
        ? selected => setSquareRevision(selected ? availableSquareRevision : undefined) : undefined}
      squareCheckoutStatus={phase.kind === "issued" ? phase.issued.squareCheckoutStatus : undefined}
      quickBooksExport={canExportQuickBooks && phase.kind === "issued" ? <InvoiceQuickBooksExport workspaceId={identity.workspaceId}
        invoiceId={invoiceId} snapshotHash={phase.issued.snapshotHash} invoiceNumber={phase.issued.paper.content.number} /> : undefined}
      onPreview={onPreview} previewDisabled={recovery !== null || storageError} onVoid={onVoid}
      customerResponse={responseRead?.customerResponse ?? deliveryRead?.customerResponse}
      canRecordResponse={responseRead?.canRecordResponse ?? false}
      responsePending={pending} onRespond={recordResponse}
      responseRecordedBy={responseRead?.recordedBy}
      canIssue={phase.kind === "review" && phase.review.canIssue}
      canSend={deliveryRead?.canSend ?? false}
      deliveryAvailable={deliveryRead?.deliveryAvailable ?? false}
      canCreateLink={deliveryRead?.canCreateLink ?? false}
      publicLink={customerLink}
      linkMessage={linkMessage}
      reviewReady={reviewReady && (phase.kind === "issued" || billing !== undefined)} pending={pending}
      onEmailChange={setEmail} onSend={value => void send(value)}
      onCreateLink={() => void createPublicLink()} onCopyLink={copyPublicLink}
      onRetry={() => { setPhase({ kind: "loading" }); setLogoLoaded(null); setLogoFailed(null); void load(); }}
      onSaveWithoutEmail={() => void issue()}
      onLogoLoad={setLogoLoaded} onLogoError={setLogoFailed}
      onBack={phase.kind === "issued" ? onList : onBack} backLabel={phase.kind === "issued" ? c.backToList : undefined} />
  </div>;
}
