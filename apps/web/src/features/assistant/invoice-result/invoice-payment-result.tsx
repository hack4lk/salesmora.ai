"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoicePaymentChatBindingSchema, invoicePaymentChatDecisionSchema, invoicePaymentChatResponseSchema,
  invoicePaymentChatTicketSchema, type InvoicePaymentChatTicket, type InvoicePaymentChatView,
} from "@salesmora/contracts";
import { InvoicePaymentRecording } from "../../invoices/invoice-payment-recording/invoice-payment-recording";
import { estimateButton } from "../../estimates/estimate-ui";
import { useEstimateAssistantRequest } from "../estimate-result/use-estimate-assistant-request";

type Props = { ticket: InvoicePaymentChatTicket; workspaceId: string; disabled?: boolean; onRefresh: () => Promise<void> };

function binding(ticket: InvoicePaymentChatTicket) {
  return invoicePaymentChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, invoiceId: ticket.invoiceId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}
export function ConnectedInvoicePayment(props: Props) {
  return <PaymentResult key={JSON.stringify([props.ticket, props.workspaceId, !!props.disabled])} {...props} />;
}
function PaymentResult({ ticket, workspaceId, disabled = false, onRefresh }: Props) {
  const request = useEstimateAssistantRequest(workspaceId, JSON.stringify(ticket));
  const [view, setView] = useState<InvoicePaymentChatView | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const mounted = useRef(false), lock = useRef(false), sequence = useRef(0);
  const message = "This payment review is unavailable or changed. Request a fresh review.";
  async function send(method: "GET" | "POST", decision?: "confirm" | "cancel", signal?: AbortSignal) {
    const identity = binding(ticket), query = new URLSearchParams({ workspace: workspaceId });
    if (method === "GET") for (const [key, value] of Object.entries(identity)) query.set(key, value);
    return request(`/api/chat/invoices/payments?${query}`, {
      method, signal, failureMessage: message,
      body: method === "POST" ? invoicePaymentChatDecisionSchema.parse({ workspaceId, request: identity, decision }) : undefined,
      parse: raw => {
        const result = invoicePaymentChatResponseSchema.parse(raw), next = result.view.ticket;
        if (JSON.stringify(invoicePaymentChatTicketSchema.parse({ ...ticket, state: next.state })) !== JSON.stringify(next) ||
            result.view.invoice.workspaceId !== workspaceId ||
            decision === "confirm" && next.state !== "confirmed" ||
            decision === "cancel" && next.state !== "cancelled") throw new Error(message);
        return result.view;
      },
    });
  }
  async function load(signal?: AbortSignal) {
    if (disabled || lock.current || signal?.aborted) return;
    const current = ++sequence.current;
    try {
      const next = await send("GET", undefined, signal);
      if (mounted.current && current === sequence.current) { setView(next); setError(""); }
    } catch (caught) {
      if (!signal?.aborted && mounted.current && current === sequence.current) {
        setView(null); setError(caught instanceof Error ? caught.message : message);
      }
    }
  }
  useEffect(() => {
    mounted.current = true;
    const abort = new AbortController(), check = () => { void load(abort.signal); };
    const initial = setTimeout(check, 0), timer = setInterval(check, 15000);
    window.addEventListener("focus", check);
    return () => {
      mounted.current = false; abort.abort(); clearTimeout(initial); clearInterval(timer); window.removeEventListener("focus", check);
    };
    // The outer key remounts this view whenever its binding or access state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function operate(decision: "confirm" | "cancel", value?: string) {
    if (!view || disabled || lock.current || view.ticket.state !== "pending" ||
        decision === "confirm" && (view.ticket.actionType === "invoice.payment.record"
          ? !view.paymentDate || !view.amount || value !== view.paymentDate
          : !view.reason || value !== view.reason)) return;
    lock.current = true; setPending(true); setError("");
    const current = ++sequence.current;
    try {
      const next = await send("POST", decision);
      if (!mounted.current || current !== sequence.current) return;
      setView(next);
      try { await onRefresh(); }
      catch { if (mounted.current) setError("The payment changed, but the conversation could not refresh."); }
    } catch (caught) {
      if (mounted.current && current === sequence.current) {
        setView(null); setError(caught instanceof Error ? caught.message : message);
      }
    } finally { lock.current = false; if (mounted.current) setPending(false); }
  }
  const complete = view && (view.ticket.actionType === "invoice.payment.record"
    ? !!view.paymentDate && !!view.amount : !!view.reason);
  return <section aria-label="Invoice payment review" aria-busy={pending} className="grid min-w-0 gap-3 print:hidden">
    {disabled || !view ? <div className="rounded-xl border border-assistant-border bg-assistant-surface p-4">
      <p role="status" className="m-0 text-sm">{disabled ? message : error || "Loading payment review."}</p>
      {error && !disabled && <button type="button" className={estimateButton} onClick={() => { void load(); }}>Retry</button>}
    </div> : <>
      {view.ticket.state === "pending" && !complete &&
        <p role="status" className="m-0">{view.ticket.actionType === "invoice.payment.record"
          ? "Provide the full amount and payment date in chat and request a fresh review."
          : "Provide a reason in chat and request a fresh review."}</p>}
      {view.ticket.state !== "pending" && view.ticket.state !== "confirmed" &&
        <p role="status" className="m-0">This payment review is {view.ticket.state}.</p>}
      <InvoicePaymentRecording {...view.invoice}
        paymentDate={view.invoice.paymentDate ?? undefined} recordedBy={view.invoice.recordedBy ?? undefined}
        defaultPaymentDate={view.paymentDate ?? view.invoice.defaultPaymentDate}
        canManagePayments={view.invoice.canManagePayments && view.ticket.state === "pending" && !!complete}
        initialReason={view.reason ?? ""} inputsReadOnly pending={pending}
        onRecordPayment={date => { void operate("confirm", date); }}
        onReversePayment={reason => { void operate("confirm", reason); }} />
      {view.ticket.state === "pending" && <button type="button" className={`${estimateButton} w-fit`}
        disabled={pending} onClick={() => { void operate("cancel"); }}>Cancel review</button>}
      {error && <p role="alert" className="m-0 text-sm">{error}</p>}
    </>}
  </section>;
}
