"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { formatMoney } from "@salesmora/ui";
import { invoiceVoidReviewData as copy } from "./invoice-void-review.data";

export type InvoiceVoidReviewProps = {
  status: "loading" | "unavailable" | "unpaid" | "overdue" | "noPaymentRequired" | "paid" | "void";
  invoiceId: string;
  invoiceNumber: string;
  invoiceName: string;
  customerName: string;
  issueDate: string;
  totalCents: number;
  canVoid: boolean;
  pending?: boolean;
  error?: string;
  initialReason?: string;
  reasonReadOnly?: boolean;
  onVoid: (reason: string) => void;
};

export function InvoiceVoidReview(props: InvoiceVoidReviewProps) {
  return <Review key={JSON.stringify([props.invoiceId, props.status, props.canVoid, props.initialReason])} {...props} />;
}

function Review({
  status,
  invoiceNumber,
  invoiceName,
  customerName,
  issueDate,
  totalCents,
  canVoid,
  pending = false,
  error,
  initialReason = "",
  reasonReadOnly = false,
  onVoid,
}: InvoiceVoidReviewProps) {
  const id = useId();
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(initialReason);
  const [invalid, setInvalid] = useState(false);
  if (status === "loading") return <p role="status">{copy.loading}</p>;
  if (status === "unavailable") return <p role="alert">{copy.unavailable}</p>;

  const eligible = status === "unpaid" || status === "overdue" || status === "noPaymentRequired";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !canVoid || !eligible) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setInvalid(true);
      reasonRef.current?.focus();
      return;
    }
    onVoid(trimmed);
  }
  const button = "min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold focus-visible:focus-ring disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <div className="grid min-w-0 gap-5">
      {error && <p role="alert" className="m-0 text-sm text-error">{error}</p>}
      <section aria-labelledby={`${id}-invoice`} className="grid min-w-0 gap-4 rounded-2xl border border-line bg-paper p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={`${id}-invoice`} className="m-0 text-xl font-semibold wrap-anywhere">{invoiceName}</h2>
          <span className="rounded-full bg-canvas px-3 py-1 text-sm font-semibold">{copy.statuses[status]}</span>
        </div>
        <dl className="m-0 grid min-w-0 gap-4 sm:grid-cols-3">
          <div><dt className="text-sm text-muted">{copy.customer}</dt><dd className="m-0 wrap-anywhere">{customerName}</dd></div>
          <div><dt className="text-sm text-muted">{copy.issued}</dt><dd className="m-0">{issueDate}</dd></div>
          <div><dt className="text-sm text-muted">{copy.total}</dt><dd className="m-0">{formatMoney(totalCents)}</dd></div>
        </dl>
        {eligible && canVoid && (
          <button ref={buttonRef} type="button" className={`${button} w-fit border-error text-error`} disabled={pending}
            onClick={() => { setOpen(true); requestAnimationFrame(() => reasonRef.current?.focus()); }}>
            {copy.open}
          </button>
        )}
        {status === "paid" && <p className="m-0 text-sm text-muted">{copy.paid}</p>}
        {status === "void" && <p role="status" className="m-0 text-sm">{copy.voided}</p>}
      </section>
      {open && eligible && canVoid && (
        <section aria-labelledby={`${id}-confirm`} className="grid min-w-0 gap-4 rounded-2xl border border-line bg-paper p-5">
          <h2 id={`${id}-confirm`} className="m-0 text-xl font-semibold wrap-anywhere">{copy.confirmTitle} {invoiceNumber}</h2>
          <p className="m-0 text-sm text-muted">{copy.consequences}</p>
          <form onSubmit={submit} noValidate className="grid min-w-0 gap-4">
            <label htmlFor={`${id}-reason`} className="text-sm font-semibold">{copy.reason}</label>
            <textarea id={`${id}-reason`} ref={reasonRef} value={reason} maxLength={1000} required disabled={pending} readOnly={reasonReadOnly}
              aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined}
              className="min-h-24 w-full min-w-0 rounded-xl border border-line bg-paper p-3 focus-visible:focus-ring"
              onChange={(event) => { setReason(event.target.value); setInvalid(false); }} />
            {invalid && <p id={`${id}-error`} role="alert" className="m-0 text-sm text-error">{copy.required}</p>}
            <div className="flex flex-wrap gap-3">
              <button type="submit" className={`${button} border-error text-error`} disabled={pending}>{copy.confirm}</button>
              <button type="button" className={`${button} border-line`} disabled={pending}
                onClick={() => { setOpen(false); setReason(initialReason); setInvalid(false); buttonRef.current?.focus(); }}>{copy.cancel}</button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
