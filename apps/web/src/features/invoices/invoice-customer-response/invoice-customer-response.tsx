"use client";

import { useId, useRef, useState } from "react";
import { ConfirmDialog, FormFeedback, MoneyText, StatusBadge } from "@salesmora/ui";
import { documentInput, documentPrimary } from "../../documents/document-ui";
import { estimateButton } from "../../estimates/estimate-ui";
import { invoiceCustomerResponseData as c } from "./invoice-customer-response.data";

export type InvoiceCustomerDecision = {
  decision: "accepted" | "declined";
  reason: string;
};

export type InvoiceCustomerResponseProps = {
  invoiceId: string;
  invoiceNumber: string;
  totalCents: number;
  status: "loading" | "unavailable" | "awaiting" | "accepted" | "declined";
  canRespond: boolean;
  audience?: "customer" | "staff";
  pending?: boolean;
  error?: string;
  /** The host binds the current invoice/snapshot and supplies the confirmed status. */
  onRespond?: (request: InvoiceCustomerDecision) => void | Promise<void>;
};

export function InvoiceCustomerResponse(props: InvoiceCustomerResponseProps) {
  return <CustomerResponse key={JSON.stringify([
    props.invoiceId, props.invoiceNumber, props.totalCents, props.status, props.canRespond, props.audience,
  ])} {...props} />;
}

function CustomerResponse({
  invoiceNumber, totalCents, status, canRespond, audience = "customer", pending = false, error, onRespond,
}: InvoiceCustomerResponseProps) {
  const copy = audience === "staff" ? { ...c, ...c.staff } : c;
  const id = useId();
  const inFlight = useRef(false);
  const [decision, setDecision] = useState<InvoiceCustomerDecision["decision"] | null>(null);
  const [reason, setReason] = useState("");
  const [working, setWorking] = useState(false);
  const [reasonError, setReasonError] = useState(false);
  const busy = pending || working;
  if (status === "loading") return <p role="status" className="m-0 text-sm">{c.loading}</p>;
  if (status === "unavailable") return <FormFeedback kind="error" message={c.unavailable} />;
  const eligible = status === "awaiting" && canRespond && !!onRespond;

  function open(next: InvoiceCustomerDecision["decision"]) {
    if (!eligible || busy) return;
    setReason("");
    setReasonError(false);
    setDecision(next);
  }

  async function confirm() {
    if (!eligible || !decision || !onRespond || busy || inFlight.current) return;
    if (decision === "declined" && reason.length > 2000) {
      setReasonError(true);
      return;
    }
    inFlight.current = true;
    setWorking(true);
    try {
      await onRespond({ decision, reason: decision === "declined" ? reason.trim() : "" });
    } finally {
      inFlight.current = false;
      setWorking(false);
    }
  }

  return <section aria-labelledby={`${id}-heading`} className="grid min-w-0 gap-4 print:hidden">
    <h2 id={`${id}-heading`} className="m-0 text-lg font-semibold">{copy.title}</h2>
    <div><StatusBadge label={c.statuses[status]} tone={status === "accepted" ? "success" : status === "declined" ? "warning" : "neutral"} /></div>
    <p className="m-0 text-sm leading-6">{status === "accepted" ? copy.accepted : status === "declined" ? copy.declined : copy.guidance}</p>
    {eligible ? <div className="grid gap-3">
      <button type="button" className={documentPrimary} disabled={busy} onClick={() => open("accepted")}>{copy.accept}</button>
      <button type="button" className={estimateButton} disabled={busy} onClick={() => open("declined")}>{copy.decline}</button>
    </div> : status === "awaiting" && <p className="m-0 text-sm leading-6 text-muted">{copy.readOnly}</p>}
    {error && !decision && <FormFeedback kind="error" message={error} />}
    <ConfirmDialog open={decision !== null && eligible} printHidden
      title={decision === "declined" ? copy.declineTitle : copy.acceptTitle}
      description={decision === "declined" ? copy.declineDescription : copy.acceptDescription}
      confirmLabel={decision === "declined" ? c.confirmDecline : c.confirmAccept}
      cancelLabel={c.cancel} pendingLabel={c.pending} pending={busy}
      error={error} confirmDisabled={reasonError}
      onClose={() => { if (!busy) setDecision(null); }} onConfirm={confirm}>
      <dl className="m-0 grid min-w-0 gap-4 text-sm">
        <div><dt className="font-semibold text-muted">{c.invoice}</dt><dd className="m-0 mt-1 wrap-anywhere">{invoiceNumber}</dd></div>
        <div><dt className="font-semibold text-muted">{c.total}</dt><dd className="m-0 mt-1"><MoneyText cents={totalCents} /></dd></div>
      </dl>
      {decision === "declined" && <div className="mt-5 grid min-w-0 gap-2">
        <label htmlFor={`${id}-reason`} className="text-sm font-semibold">{c.reason}</label>
        <textarea id={`${id}-reason`} value={reason} maxLength={2000} rows={3} disabled={busy}
          className={documentInput} aria-invalid={reasonError} aria-describedby={`${id}-reason-help`}
          onChange={event => { setReason(event.target.value); setReasonError(false); }} />
        <p id={`${id}-reason-help`} className="m-0 text-sm leading-6 text-muted">{copy.reasonHint} {c.reasonCount(reason.length)}</p>
        {reasonError && <FormFeedback kind="error" message={c.reasonTooLong} />}
      </div>}
    </ConfirmDialog>
  </section>;
}
