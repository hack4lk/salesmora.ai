"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoiceDraftChatBindingSchema, invoiceDraftChatDecisionSchema, invoiceDraftChatResponseSchema,
  invoiceDraftChatTicketSchema, type InvoiceDraftChatTicket, type InvoiceDraftChatView, type InvoiceDraftValues,
} from "@salesmora/contracts";
import { estimateButton } from "../../estimates/estimate-ui";
import { InvoiceDetailsPage } from "../../invoices/invoice-details-page/invoice-details-page";
import { useEstimateAssistantRequest } from "../estimate-result/use-estimate-assistant-request";

type Props = { ticket: InvoiceDraftChatTicket; workspaceId: string; disabled?: boolean; onRefresh: () => Promise<void> };
function binding(ticket: InvoiceDraftChatTicket) {
  return invoiceDraftChatBindingSchema.parse({ id: ticket.id, actionType: ticket.actionType,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion });
}
export function ConnectedInvoiceDraft(props: Props) {
  return <DraftResult key={JSON.stringify([props.ticket, props.workspaceId, !!props.disabled])} {...props} />;
}
function DraftResult({ ticket, workspaceId, disabled = false, onRefresh }: Props) {
  const request = useEstimateAssistantRequest(workspaceId, JSON.stringify(ticket));
  const [view, setView] = useState<InvoiceDraftChatView | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const mounted = useRef(false), lock = useRef(false), sequence = useRef(0);
  const message = "This invoice Draft review is unavailable or changed. Request a fresh review.";
  async function send(method: "GET" | "POST", decision?: "confirm" | "cancel", signal?: AbortSignal) {
    const identity = binding(ticket), query = new URLSearchParams({ workspace: workspaceId });
    if (method === "GET") for (const [key, value] of Object.entries(identity)) query.set(key, value);
    return request(`/api/chat/invoices/drafts?${query}`, {
      method, signal, failureMessage: message,
      body: method === "POST" ? invoiceDraftChatDecisionSchema.parse({ workspaceId, request: identity, decision }) : undefined,
      parse: raw => {
        const result = invoiceDraftChatResponseSchema.parse(raw), next = result.view.ticket;
        if (JSON.stringify(invoiceDraftChatTicketSchema.parse({ ...ticket, state: next.state })) !== JSON.stringify(next) ||
            result.view.workspaceId !== workspaceId ||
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
  async function operate(decision: "confirm" | "cancel") {
    if (!view || disabled || lock.current || view.ticket.state !== "pending") return;
    lock.current = true; setPending(true); setError("");
    const current = ++sequence.current;
    try {
      const next = await send("POST", decision);
      if (!mounted.current || current !== sequence.current) return;
      setView(next);
      try { await onRefresh(); }
      catch { if (mounted.current) setError("The Draft changed, but the conversation could not refresh."); }
    } catch (caught) {
      if (mounted.current && current === sequence.current) {
        setView(null); setError(caught instanceof Error ? caught.message : message);
      }
    } finally { lock.current = false; if (mounted.current) setPending(false); }
  }
  function details(values: InvoiceDraftValues) {
    if (!view) return null;
    const parent = view.parent;
    const linked = parent.type === "lead" ? { ...parent, type: "lead" as const } : { ...parent, type: parent.type };
    return <InvoiceDetailsPage reviewOnly values={{ ...values, paymentLink: values.paymentLink ?? "",
      items: values.items.map((item, index) => ({ ...item, id: `invoice-review-${index}` })) }}
      linkedRecord={{ record: linked }} members={view.members} canViewInternalNotes
      onChange={() => {}} onBack={() => {}} onContinue={() => {}} />;
  }
  return <section aria-label="Invoice Draft review" aria-busy={pending} className="grid min-w-0 gap-3 print:hidden">
    {disabled || !view ? <div className="rounded-xl border border-assistant-border bg-assistant-surface p-4">
      <p role="status" className="m-0 text-sm">{disabled ? message : error || "Loading invoice Draft review."}</p>
      {error && !disabled && <button type="button" className={estimateButton} onClick={() => { void load(); }}>Retry</button>}
    </div> : <>
      {view.ticket.state === "pending" && <>
        <h2 className="m-0 text-lg font-semibold">Review proposed invoice Draft</h2>
        <p className="m-0 text-sm">Nothing is saved until you confirm. Issuing and sending require separate reviews.</p>
        {view.current && <details><summary>Current saved Draft</summary>{details(view.current.values)}</details>}
        {details(view.proposed)}
        <div className="flex flex-wrap gap-3">
          <button type="button" className={estimateButton} disabled={pending} onClick={() => { void operate("confirm"); }}>
            {view.current ? "Confirm invoice changes" : "Create invoice Draft"}
          </button>
          <button type="button" className={estimateButton} disabled={pending} onClick={() => { void operate("cancel"); }}>Cancel review</button>
        </div>
      </>}
      {view.ticket.state === "confirmed" && view.receipt && <p role="status" className="m-0">
        Invoice Draft saved. <a href={`/invoices/${view.receipt.id}`} className="underline">Open Draft</a>
      </p>}
      {view.ticket.state !== "pending" && view.ticket.state !== "confirmed" &&
        <p role="status" className="m-0">This invoice Draft review is {view.ticket.state}.</p>}
      {error && <p role="alert" className="m-0 text-sm">{error}</p>}
    </>}
  </section>;
}
