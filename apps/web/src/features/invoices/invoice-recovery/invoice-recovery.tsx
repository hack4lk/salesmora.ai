"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { invoiceConversionResultSchema, invoiceDraftResolutionResultSchema, invoiceDraftSaveResultSchema } from "@salesmora/contracts";
import { ConfirmDialog } from "@salesmora/ui";
import { apiRequest, ApiRequestError } from "../../api/api-request";
import { documentPanel } from "../../documents/document-ui";
import { estimateButton } from "../../estimates/estimate-ui";
import {
  listPendingInvoices, removePendingInvoice, subscribeToInvoiceRecovery,
  type InvoiceRecoveryIdentity, type PendingInvoiceSubmission,
} from "../invoice-draft-editor/invoice-draft-recovery";
import { invoiceRecoveryData as c } from "./invoice-recovery.data";

export function useInvoiceRecovery(
  identity: InvoiceRecoveryIdentity,
  enabled: boolean,
  inFlightRef: RefObject<boolean>,
  setPending: Dispatch<SetStateAction<boolean>>,
  onResolved?: () => void,
  onRecovered?: (invoiceId: string) => void,
  onStart?: () => void,
) {
  const [recoveries, setRecoveries] = useState<PendingInvoiceSubmission[] | null>(enabled ? null : []);
  const [storageError, setStorageError] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [recoveredInvoiceId, setRecoveredInvoiceId] = useState<string | null>(null);
  const [resolveRecord, setResolveRecord] = useState<PendingInvoiceSubmission | null>(null);
  const refreshSequence = useRef(0);

  const refreshRecoveries = useCallback(() => {
    const sequence = ++refreshSequence.current;
    return listPendingInvoices({ userId: identity.userId, workspaceId: identity.workspaceId }).then(records => {
      if (sequence === refreshSequence.current) { setRecoveries(records); setStorageError(false); }
      return true;
    }, () => {
      if (sequence === refreshSequence.current) { setRecoveries(null); setStorageError(true); }
      return false;
    });
  }, [identity.userId, identity.workspaceId]);

  useEffect(() => {
    if (!enabled) return;
    const sequence = refreshSequence;
    void refreshRecoveries();
    const unsubscribe = subscribeToInvoiceRecovery(() => { void refreshRecoveries(); });
    return () => { sequence.current++; unsubscribe(); };
  }, [enabled, refreshRecoveries]);

  async function recover(submission: PendingInvoiceSubmission, action: "retry" | "resolve") {
    if (inFlightRef.current) return;
    inFlightRef.current = true; setPending(true); setRecoveryMessage(""); onStart?.();
    let savedId: string | undefined;
    try {
      const body = { ...submission.input, actorId: submission.userId };
      const outcome = submission.version === 2
        ? await apiRequest(action === "retry" ? "/api/invoices/conversion"
          : `/api/invoices/conversion-operations/${encodeURIComponent(submission.input.submissionId)}/resolve`, {
          method: "POST", body, parse: raw => invoiceConversionResultSchema.parse(raw), failureMessage: c.recoveryFailed,
        })
        : action === "retry"
        ? { state: "created" as const, invoiceId: (await apiRequest("/api/invoices", {
          method: "POST", body, parse: raw => invoiceDraftSaveResultSchema.parse(raw), failureMessage: c.recoveryFailed,
        })).id }
        : await apiRequest(`/api/invoices/creation-operations/${encodeURIComponent(submission.input.submissionId)}/resolve`, {
          method: "POST", body, parse: raw => invoiceDraftResolutionResultSchema.parse(raw), failureMessage: c.recoveryFailed,
        });
      try { await removePendingInvoice(submission); }
      catch { setRecoveryMessage(c.recoveryCleanupFailed); await refreshRecoveries(); return; }
      await refreshRecoveries();
      onResolved?.();
      if (outcome.state === "created") {
        setRecoveryMessage(c.recoveryCreated(outcome.invoiceId));
        setRecoveredInvoiceId(outcome.invoiceId);
        savedId = outcome.invoiceId;
      } else setRecoveryMessage(outcome.state === "duplicate" ? c.conversionDuplicate : c.recoveryCancelled);
    } catch (failure) {
      const code = failure instanceof ApiRequestError && failure.details && typeof failure.details === "object" &&
        "code" in failure.details ? failure.details.code : undefined;
      if (action === "retry" && failure instanceof ApiRequestError && failure.status === 409 && code === "cancelled") {
        try { await removePendingInvoice(submission); setRecoveryMessage(c.recoveryCancelled); }
        catch { setRecoveryMessage(c.recoveryCleanupFailed); }
        await refreshRecoveries();
        onResolved?.();
      } else setRecoveryMessage(c.recoveryFailed);
    } finally { inFlightRef.current = false; setPending(false); setResolveRecord(null); }
    if (savedId) onRecovered?.(savedId);
  }

  return {
    recoveries, storageError, recoveryMessage, recoveredInvoiceId, resolveRecord,
    setStorageError, setRecoveryMessage, setResolveRecord, refreshRecoveries, recover,
  };
}

export function InvoiceRecoveryPanel({ recovery, pending, showEmpty = false, onClose }: {
  recovery: ReturnType<typeof useInvoiceRecovery>;
  pending: boolean;
  showEmpty?: boolean;
  onClose?: () => void;
}) {
  const { recoveries, storageError, recoveryMessage, resolveRecord, setResolveRecord, refreshRecoveries, recover } = recovery;
  return <>
    {(showEmpty || storageError || recoveries === null || recoveries.length > 0 || recoveryMessage) &&
      <section aria-label={c.recoveryTitle} className={`${documentPanel} grid min-w-0 gap-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-lg font-semibold">{c.recoveryTitle}</h2>
          {onClose && <button type="button" className={estimateButton} disabled={pending} onClick={onClose}>{c.recoveryClose}</button>}
        </div>
        {storageError ? <><p role="alert" className="m-0">{c.recoveryUnavailable}</p>
          <div><button type="button" className={estimateButton} disabled={pending} onClick={() => void refreshRecoveries()}>{c.recoveryRetryStorage}</button></div></>
          : recoveries === null ? <p role="status" className="m-0">{c.recoveryLoading}</p>
            : recoveries.length === 0 && showEmpty ? <p role="status" className="m-0">{c.recoveryNone}</p>
            : recoveries.length > 0 && <><p className="m-0 text-sm text-muted">{recoveries.some(item => item.version === 2) ? c.conversionDescription : c.recoveryDescription}</p>
              <ul className="m-0 grid list-none gap-4 p-0">{recoveries.map(item =>
                <li key={item.input.submissionId} className="grid min-w-0 gap-2 rounded-xl border border-line p-4">
                  <span className="font-semibold">{item.version === 2 ? c.conversionEntry : c.recoveryEntry}</span>
                  <span className="text-sm text-muted wrap-anywhere">{item.input.submissionId}</span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={estimateButton} disabled={pending} onClick={() => void recover(item, "retry")}>{item.version === 2 ? c.conversionRetry : c.recoveryRetry}</button>
                    <button type="button" className={estimateButton} disabled={pending} onClick={() => setResolveRecord(item)}>{item.version === 2 ? c.conversionResolve : c.recoveryResolve}</button>
                  </div>
                </li>)}</ul></>}
        {recoveryMessage && <p role="status" className="m-0 wrap-anywhere">{recoveryMessage}</p>}
      </section>}
    <ConfirmDialog open={resolveRecord !== null} title={resolveRecord?.version === 2 ? c.conversionResolveTitle : c.recoveryResolveTitle}
      description={resolveRecord?.version === 2 ? c.conversionResolveDescription : c.recoveryResolveDescription}
      confirmLabel={c.recoveryConfirm} cancelLabel={c.recoveryCancel} pending={pending}
      onClose={() => setResolveRecord(null)} onConfirm={() => { if (resolveRecord) void recover(resolveRecord, "resolve"); }} />
  </>;
}
