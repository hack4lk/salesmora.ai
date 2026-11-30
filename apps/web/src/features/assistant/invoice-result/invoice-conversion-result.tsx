"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoiceConversionChatBindingSchema, invoiceConversionChatDecisionSchema, invoiceConversionChatResponseSchema,
  invoiceConversionChatTicketSchema, type InvoiceConversionChatTicket, type InvoiceConversionChatView,
} from "@salesmora/contracts";
import { InvoiceConversionReview } from "../../documents/document-intake/document-intake";
import { estimateButton } from "../../estimates/estimate-ui";
import { useEstimateAssistantRequest } from "../estimate-result/use-estimate-assistant-request";

type Props = { ticket: InvoiceConversionChatTicket; workspaceId: string; disabled?: boolean; onRefresh: () => Promise<void> };
function binding(ticket: InvoiceConversionChatTicket) {
  return invoiceConversionChatBindingSchema.parse({
    id: ticket.id, actionType: ticket.actionType, estimateId: ticket.estimateId,
    inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash,
  });
}
export function ConnectedInvoiceConversion(props: Props) {
  return <ConversionResult key={JSON.stringify([props.ticket, props.workspaceId, !!props.disabled])} {...props} />;
}
function ConversionResult({ ticket, workspaceId, disabled = false, onRefresh }: Props) {
  const request = useEstimateAssistantRequest(workspaceId, JSON.stringify(ticket));
  const [view, setView] = useState<InvoiceConversionChatView | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const mounted = useRef(false), lock = useRef(false), sequence = useRef(0);
  const message = "This conversion review is unavailable or changed. Request a fresh review.";
  async function send(method: "GET" | "POST", decision?: "confirm" | "cancel", signal?: AbortSignal) {
    const identity = binding(ticket), query = new URLSearchParams({ workspace: workspaceId });
    if (method === "GET") for (const [key, value] of Object.entries(identity)) query.set(key, value);
    return request(`/api/chat/invoices/conversions?${query}`, {
      method, signal, failureMessage: message,
      body: method === "POST" ? invoiceConversionChatDecisionSchema.parse({ workspaceId, request: identity, decision }) : undefined,
      parse: raw => {
        const result = invoiceConversionChatResponseSchema.parse(raw), next = result.view.ticket;
        if (JSON.stringify(invoiceConversionChatTicketSchema.parse({ ...ticket, state: next.state })) !== JSON.stringify(next) ||
            result.view.review.workspaceId !== workspaceId ||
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
      catch { if (mounted.current) setError("The conversion changed, but the conversation could not refresh."); }
    } catch (caught) {
      if (mounted.current && current === sequence.current) {
        setView(null); setError(caught instanceof Error ? caught.message : message);
      }
    } finally { lock.current = false; if (mounted.current) setPending(false); }
  }
  return <section aria-label="Invoice conversion review" aria-busy={pending} className="grid min-w-0 gap-3 print:hidden">
    {disabled || !view ? <div className="rounded-xl border border-assistant-border bg-assistant-surface p-4">
      <p role="status" className="m-0 text-sm">{disabled ? message : error || "Loading conversion review."}</p>
      {error && !disabled && <button type="button" className={estimateButton} onClick={() => { void load(); }}>Retry</button>}
    </div> : <>
      {view.ticket.state === "pending" && <>
        <InvoiceConversionReview review={view.review} />
        <div className="flex flex-wrap gap-3">
          <button type="button" className={estimateButton} disabled={pending} onClick={() => { void operate("confirm"); }}>Convert to invoice Draft</button>
          <button type="button" className={estimateButton} disabled={pending} onClick={() => { void operate("cancel"); }}>Cancel review</button>
        </div>
      </>}
      {view.ticket.state === "confirmed" && <p role="status" className="m-0">
        {view.receipt?.state === "created" ? <>Invoice Draft created. <a href={`/invoices/${view.receipt.invoiceId}`} className="underline">Open Draft</a></>
          : "This estimate has already been converted."}
      </p>}
      {view.ticket.state !== "pending" && view.ticket.state !== "confirmed" &&
        <p role="status" className="m-0">This conversion review is {view.ticket.state}.</p>}
      {error && <p role="alert" className="m-0 text-sm">{error}</p>}
    </>}
  </section>;
}
