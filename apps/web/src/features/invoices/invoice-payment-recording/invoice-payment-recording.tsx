"use client";

import { useRef, useState, type FormEvent } from "react";
import { invoicePaymentRecordingCopy as copy } from "./invoice-payment-recording.data";

export type InvoicePaymentRecordingStatus =
  | "loading"
  | "unavailable"
  | "unpaid"
  | "overdue"
  | "paid"
  | "void"
  | "noPaymentRequired";

export type InvoicePaymentHistoryEntry = {
  id: string;
  action: "recorded" | "reversed";
  amountCents: number;
  date: string;
  actor: string;
  reason?: string;
};

export type InvoicePaymentRecordingProps = {
  status: InvoicePaymentRecordingStatus;
  invoiceNumber: string;
  customerName: string;
  issueDate: string;
  dueDate: string;
  totalCents: number;
  defaultPaymentDate: string;
  paymentDate?: string;
  recordedBy?: string;
  history?: readonly InvoicePaymentHistoryEntry[];
  canManagePayments: boolean;
  initialReason?: string;
  inputsReadOnly?: boolean;
  pending?: boolean;
  error?: string;
  onRecordPayment: (paymentDate: string) => void;
  onReversePayment: (reason: string) => void;
};

function formatCurrency(cents: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}

export function InvoicePaymentRecording({
  status,
  invoiceNumber,
  customerName,
  issueDate,
  dueDate,
  totalCents,
  defaultPaymentDate,
  paymentDate,
  recordedBy,
  history = [],
  canManagePayments,
  initialReason = "",
  inputsReadOnly = false,
  pending = false,
  error,
  onRecordPayment,
  onReversePayment,
}: InvoicePaymentRecordingProps) {
  const [activeForm, setActiveForm] = useState<"record" | "reverse" | null>(
    null,
  );
  const [selectedDate, setSelectedDate] = useState(defaultPaymentDate);
  const [reason, setReason] = useState(initialReason);
  const [reasonError, setReasonError] = useState(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const zeroTotal = totalCents === 0 || status === "noPaymentRequired";
  const paid = !zeroTotal && status === "paid";
  const amountLabel = zeroTotal || status === "void"
    ? copy.total
    : paid
      ? copy.amountPaid
      : copy.fullAmountDue;
  const statusLabel = status === "void" ? copy.void : zeroTotal
    ? copy.noPaymentRequired
    : paid
      ? copy.paid
      : status === "overdue"
        ? copy.overdue
        : copy.unpaid;
  const latestReversal = history.find((entry) => entry.action === "reversed");

  if (status === "loading") {
    return (
      <div className="mx-auto max-w-3xl" role="status">
        {copy.loading}
      </div>
    );
  }

  if (status === "unavailable") {
    return (
      <div className="mx-auto max-w-3xl" role="alert">
        {copy.unavailable}
      </div>
    );
  }

  function submitRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !event.currentTarget.reportValidity()) return;
    onRecordPayment(selectedDate);
  }

  function submitReversal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !event.currentTarget.reportValidity()) return;
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      setReasonError(true);
      reasonRef.current?.focus();
      return;
    }
    onReversePayment(trimmedReason);
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">{copy.title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {copy.description}
        </p>
      </header>

      <section
        aria-labelledby="invoice-payment-summary"
        className="min-w-0 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="invoice-payment-summary"
            className="text-lg font-semibold text-slate-900"
          >
            {copy.invoice} {invoiceNumber}
          </h2>
          <span
            className={
              paid
                ? "rounded-full bg-emerald-100 px-3 py-1 text-sm font-semibold text-emerald-900"
                : status === "overdue" && !zeroTotal
                  ? "rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900"
                  : "rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700"
            }
          >
            {statusLabel}
          </span>
        </div>
        <p className="mt-2 text-sm text-slate-600">{customerName}</p>
        <dl className="mt-5 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-sm text-slate-600">{copy.issueDate}</dt>
            <dd className="mt-1 break-words text-sm font-medium text-slate-900">
              {formatDate(issueDate)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm text-slate-600">{copy.dueDate}</dt>
            <dd className="mt-1 break-words text-sm font-medium text-slate-900">
              {formatDate(dueDate)}
            </dd>
          </div>
        </dl>
        <div className="mt-5 flex flex-wrap justify-between gap-3 border-t border-slate-200 pt-4">
          <span className="font-semibold text-slate-900">{amountLabel}</span>
          <span className="font-semibold tabular-nums text-slate-900">
            {formatCurrency(totalCents)}
          </span>
        </div>
      </section>

      <section
        aria-labelledby="invoice-payment-record"
        className="min-w-0 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="invoice-payment-record"
            className="text-lg font-semibold text-slate-900"
          >
            {copy.paymentRecord}
          </h2>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700">
            {status === "void"
              ? copy.void
              : zeroTotal
              ? copy.noPaymentRequired
              : paid
                ? copy.recorded
                : latestReversal
                  ? copy.reversed
                  : copy.noPaymentRecorded}
          </span>
        </div>

        {error && (
          <p className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">
            {error}
          </p>
        )}

        {zeroTotal ? (
          <p className="mt-4 text-sm text-slate-600">{copy.noPaymentDescription}</p>
        ) : paid ? (
          <div className="mt-4 grid gap-4">
            {paymentDate && recordedBy && (
              <p className="text-sm text-slate-700">
                {copy.paidOn(formatDate(paymentDate), recordedBy)}
              </p>
            )}
            {canManagePayments && (
              <button
                className="min-h-11 w-fit rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                type="button"
                disabled={pending}
                onClick={() => setActiveForm("reverse")}
              >
                {pending && activeForm === "reverse"
                  ? copy.reversingPayment
                  : copy.reversePaymentRecord}
              </button>
            )}
          </div>
        ) : null}

        {canManagePayments && status !== "void" && !paid && !zeroTotal && (
          <div className="mt-4">
            {activeForm !== "record" ? (
              <button
                className="min-h-11 rounded-lg bg-emerald-200 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                type="button"
                disabled={pending}
                onClick={() => {
                  setSelectedDate(defaultPaymentDate);
                  setActiveForm("record");
                }}
              >
                {copy.recordFullPayment}
              </button>
            ) : (
              <form className="grid gap-4" onSubmit={submitRecord}>
                <div className="grid gap-2">
                  <label
                    className="text-sm font-semibold text-slate-900"
                    htmlFor="invoice-payment-date"
                  >
                    {copy.dateReceived}
                  </label>
                  <input
                    className="min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                    disabled={pending}
                    id="invoice-payment-date"
                    name="paymentDate"
                    required
                    readOnly={inputsReadOnly}
                    type="date"
                    value={selectedDate}
                    onChange={(event) => setSelectedDate(event.currentTarget.value)}
                  />
                </div>
                <dl className="flex items-baseline justify-between gap-4">
                  <dt className="text-sm font-semibold text-slate-900">
                    {copy.amountToRecord}
                  </dt>
                  <dd className="text-sm tabular-nums text-slate-900">
                    {formatCurrency(totalCents)}
                  </dd>
                </dl>
                <div className="flex flex-wrap gap-3">
                  <button
                    className="min-h-11 rounded-lg bg-emerald-200 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-emerald-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={pending}
                    type="submit"
                  >
                    {pending ? copy.recordingPayment : copy.recordPayment}
                  </button>
                  <button
                    className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                    disabled={pending}
                    type="button"
                    onClick={() => setActiveForm(null)}
                  >
                    {copy.cancel}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {paid && canManagePayments && activeForm === "reverse" && (
          <form className="mt-4 grid gap-4" onSubmit={submitReversal}>
            <div className="grid gap-2">
              <label
                className="text-sm font-semibold text-slate-900"
                htmlFor="invoice-payment-reason"
              >
                {copy.reasonForCorrection}
              </label>
              <textarea
                className="min-h-24 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                disabled={pending}
                id="invoice-payment-reason"
                maxLength={1000}
                ref={reasonRef}
                required
                readOnly={inputsReadOnly}
                value={reason}
                aria-describedby={
                  reasonError
                    ? "invoice-payment-reason-help invoice-payment-reason-error"
                    : "invoice-payment-reason-help"
                }
                aria-invalid={reasonError}
                onChange={(event) => {
                  setReason(event.currentTarget.value);
                  if (event.currentTarget.value.trim()) setReasonError(false);
                }}
              />
              <p
                className="text-sm leading-5 text-slate-600"
                id="invoice-payment-reason-help"
              >
                {copy.reasonHelp}
              </p>
              {reasonError && (
                <p
                  className="text-sm text-red-800"
                  id="invoice-payment-reason-error"
                  role="alert"
                >
                  {copy.reasonRequired}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                className="min-h-11 rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-900 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={pending}
                type="submit"
              >
                {pending ? copy.reversingPayment : copy.confirmReversal}
              </button>
              <button
                className="min-h-11 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                disabled={pending}
                type="button"
                onClick={() => {
                  setReason(initialReason);
                  setActiveForm(null);
                }}
              >
                {copy.cancel}
              </button>
            </div>
          </form>
        )}

        {history.length > 0 && (
          <ul
            aria-label={copy.paymentHistory}
            className="mt-5 grid gap-3 border-t border-slate-200 pt-4"
          >
            {history.map((entry) => (
              <li
                className="min-w-0 rounded-lg border border-slate-200 p-3"
                key={entry.id}
              >
                <strong className="block text-sm font-semibold text-slate-900">
                  {entry.action === "recorded"
                    ? copy.paymentRecorded
                    : copy.paymentRecordReversed}{" "}
                  · {formatCurrency(entry.amountCents)}
                </strong>
                <span className="mt-1 block break-words text-sm text-slate-600">
                  {formatDate(entry.date)} · {entry.actor}
                  {entry.reason ? ` · ${entry.reason}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
