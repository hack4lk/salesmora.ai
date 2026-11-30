"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoiceVoidChatBindingSchema, invoiceVoidChatDecisionSchema, invoiceVoidChatResponseSchema,
  invoiceVoidChatTicketSchema, type InvoiceVoidChatTicket, type InvoiceVoidChatView,
} from "@salesmora/contracts";
import { InvoiceVoidReview } from "../../invoices/invoice-void-review/invoice-void-review";
import { estimateButton } from "../../estimates/estimate-ui";
import { useEstimateAssistantRequest } from "../estimate-result/use-estimate-assistant-request";

type Props = {
  ticket: InvoiceVoidChatTicket;
  workspaceId: string;
  disabled?: boolean;
  onRefresh: () => Promise<void>;
};

function binding(ticket: InvoiceVoidChatTicket) {
  return invoiceVoidChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, invoiceId: ticket.invoiceId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}

export function ConnectedInvoiceVoid(props: Props) {
  return <InvoiceVoidResult key={JSON.stringify([props.ticket, props.workspaceId, !!props.disabled])} {...props} />;
}

function InvoiceVoidResult({ ticket, workspaceId, disabled = false, onRefresh }: Props) {
  const request = useEstimateAssistantRequest(workspaceId, JSON.stringify(ticket));
  const [view, setView] = useState<InvoiceVoidChatView | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const mounted = useRef(false), lock = useRef(false), sequence = useRef(0);
  const message = "This invoice review is unavailable or changed. Request a fresh review.";
  async function send(method: "GET" | "POST", decision?: "confirm" | "cancel", signal?: AbortSignal) {
    const identity = binding(ticket), query = new URLSearchParams({ workspace: workspaceId });
    if (method === "GET") for (const [key, value] of Object.entries(identity)) query.set(key, value);
    return request(`/api/chat/invoices/voids?${query}`, {
      method, signal, failureMessage: message,
      body: method === "POST" ? invoiceVoidChatDecisionSchema.parse({ workspaceId, request: identity, decision }) : undefined,
      parse: raw => {
        const result = invoiceVoidChatResponseSchema.parse(raw), next = result.view.ticket;
        if (JSON.stringify(invoiceVoidChatTicketSchema.parse({ ...ticket, state: next.state })) !== JSON.stringify(next) ||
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
  async function operate(decision: "confirm" | "cancel", reason?: string) {
    if (!view || disabled || lock.current || view.ticket.state !== "pending" ||
        decision === "confirm" && (!view.reason || reason !== view.reason)) return;
    lock.current = true; setPending(true); setError("");
    const current = ++sequence.current;
    try {
      const next = await send("POST", decision);
      if (!mounted.current || current !== sequence.current) return;
      setView(next);
      try { await onRefresh(); }
      catch { if (mounted.current) setError("The invoice changed, but the conversation could not refresh."); }
    } catch (caught) {
      if (mounted.current && current === sequence.current) {
        setView(null); setError(caught instanceof Error ? caught.message : message);
      }
    } finally { lock.current = false; if (mounted.current) setPending(false); }
  }
  return <section aria-label="Invoice void review" aria-busy={pending} className="grid min-w-0 gap-3 print:hidden">
    {disabled || !view ? <div className="rounded-xl border border-assistant-border bg-assistant-surface p-4">
      <p role="status" className="m-0 text-sm">{disabled ? message : error || "Loading invoice review."}</p>
      {error && !disabled && <button type="button" className={estimateButton} onClick={() => { void load(); }}>Retry</button>}
    </div> : <>
      {view.ticket.state === "pending" && !view.reason &&
        <p role="status" className="m-0">Provide a reason in chat and request a fresh review.</p>}
      {view.ticket.state !== "pending" && view.ticket.state !== "confirmed" &&
        <p role="status" className="m-0">This invoice review is {view.ticket.state}.</p>}
      <InvoiceVoidReview {...view.invoice}
        canVoid={view.invoice.canVoid && view.ticket.state === "pending" && !!view.reason}
        initialReason={view.reason} reasonReadOnly pending={pending}
        onVoid={reason => { void operate("confirm", reason); }} />
      {view.ticket.state === "pending" && <button type="button" className={`${estimateButton} w-fit`}
        disabled={pending} onClick={() => { void operate("cancel"); }}>Cancel review</button>}
      {error && <p role="alert" className="m-0 text-sm">{error}</p>}
    </>}
  </section>;
}
