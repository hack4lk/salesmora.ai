"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoiceSendChatBindingSchema, invoiceSendChatDecisionSchema, invoiceSendChatResponseSchema,
  invoiceSendChatTicketSchema, type InvoiceSendChatTicket, type InvoiceSendChatView,
} from "@salesmora/contracts";
import { InvoiceReviewPage } from "../../invoices/invoice-review-page/invoice-review-page";
import { estimateButton } from "../../estimates/estimate-ui";
import { useEstimateAssistantRequest } from "../estimate-result/use-estimate-assistant-request";

type Props = { ticket: InvoiceSendChatTicket; workspaceId: string; disabled?: boolean; onRefresh: () => Promise<void> };
function binding(ticket: InvoiceSendChatTicket) {
  return invoiceSendChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, invoiceId: ticket.invoiceId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}
export function ConnectedInvoiceSend(props: Props) {
  return <SendResult key={JSON.stringify([props.ticket, props.workspaceId, !!props.disabled])} {...props} />;
}
function SendResult({ ticket, workspaceId, disabled = false, onRefresh }: Props) {
  const request = useEstimateAssistantRequest(workspaceId, JSON.stringify(ticket));
  const [view, setView] = useState<InvoiceSendChatView | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [logoLoaded, setLogoLoaded] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState<string | null>(null);
  const mounted = useRef(false), lock = useRef(false), sequence = useRef(0);
  const message = "This delivery review is unavailable or changed. Request a fresh review.";
  async function send(method: "GET" | "POST", decision?: "confirm" | "cancel", signal?: AbortSignal) {
    const identity = binding(ticket), query = new URLSearchParams({ workspace: workspaceId });
    if (method === "GET") for (const [key, value] of Object.entries(identity)) query.set(key, value);
    return request(`/api/chat/invoices/sends?${query}`, {
      method, signal, failureMessage: message,
      body: method === "POST" ? invoiceSendChatDecisionSchema.parse({ workspaceId, request: identity, decision }) : undefined,
      parse: raw => {
        const result = invoiceSendChatResponseSchema.parse(raw), next = result.view.ticket;
        if (JSON.stringify(invoiceSendChatTicketSchema.parse({ ...ticket, state: next.state })) !== JSON.stringify(next) ||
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
  async function operate(decision: "confirm" | "cancel", recipient?: string) {
    if (!view || disabled || lock.current || view.ticket.state !== "pending" ||
        decision === "confirm" && recipient !== view.recipientEmail) return;
    lock.current = true; setPending(true); setError("");
    const current = ++sequence.current;
    try {
      const next = await send("POST", decision);
      if (!mounted.current || current !== sequence.current) return;
      setView(next);
      try { await onRefresh(); }
      catch { if (mounted.current) setError("The delivery changed, but the conversation could not refresh."); }
    } catch (caught) {
      if (mounted.current && current === sequence.current) {
        setView(null); setError(caught instanceof Error ? caught.message : message);
      }
    } finally { lock.current = false; if (mounted.current) setPending(false); }
  }
  const paper = view?.invoice.paper;
  const logo = paper?.content.business.logoPath;
  return <section aria-label="Invoice delivery review" aria-busy={pending} className="grid min-w-0 gap-3 print:hidden">
    {disabled || !view || !paper ? <div className="rounded-xl border border-assistant-border bg-assistant-surface p-4">
      <p role="status" className="m-0 text-sm">{disabled ? message : error || "Loading delivery review."}</p>
      {error && !disabled && <button type="button" className={estimateButton} onClick={() => { void load(); }}>Retry</button>}
    </div> : <>
      {view.ticket.state === "confirmed" && <p role="status" className="m-0">
        {view.receipt?.state === "queued" ? "Email queued. Delivery is not yet confirmed."
          : view.receipt?.state === "sent" ? "Email accepted by the provider." : "Email delivery failed."}
      </p>}
      {view.ticket.state !== "pending" && view.ticket.state !== "confirmed" &&
        <p role="status" className="m-0">This delivery review is {view.ticket.state}.</p>}
      {view.ticket.state === "pending" && logo && logoLoaded !== logo && <p role={logoFailed === logo ? "alert" : "status"} className="m-0">
        {logoFailed === logo ? "The invoice logo could not be loaded. Request a fresh review." : "Loading invoice logo."}
      </p>}
      {view.ticket.state === "pending" && <InvoiceReviewPage state={{ kind: "issued", source: {
        state: "issued", number: paper.content.number, content: paper.content, amounts: paper.amounts,
      }, delivery: view.delivery.delivery.state }} email={view.recipientEmail} emailReadOnly canIssue={false} canSend
        deliveryAvailable reviewReady={!logo || logoLoaded === logo && logoFailed !== logo} pending={pending}
        onSend={value => { void operate("confirm", value); }} onLogoLoad={setLogoLoaded} onLogoError={setLogoFailed} />}
      {view.ticket.state === "pending" && <button type="button" className={`${estimateButton} w-fit`}
        disabled={pending} onClick={() => { void operate("cancel"); }}>Cancel review</button>}
      {error && <p role="alert" className="m-0 text-sm">{error}</p>}
    </>}
  </section>;
}
