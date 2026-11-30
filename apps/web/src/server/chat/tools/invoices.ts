import "server-only";
import { invoiceChatQuerySchema, invoiceChatReadEvidenceSchema, invoiceConversionChatProposeSchema, invoiceDraftChatProposeSchema, invoiceIssueChatProposeSchema, invoicePaymentChatProposeSchema, invoiceSendChatProposeSchema } from "@salesmora/contracts";
import { readInvoiceForAssistant, proposeInvoiceChatConversion, proposeInvoiceChatDraft, proposeInvoiceChatIssue, proposeInvoiceChatSend, proposeInvoiceChatVoid, proposeInvoiceChatPayment, InvoiceDraftConflictError, InvoiceDraftContextError, InvoiceDraftValidationError } from "@salesmora/data";
import { stageChatEvidence } from "../request-context";
import type { ChatToolHandler } from "./types";

export const invoicesQuery: ChatToolHandler = async (context, raw) => {
  const { request } = invoiceChatQuerySchema.parse(raw);
  const selected = context.surface === "invoice.detail"
    ? context.pageContext.recordRefs?.find(ref => ref.type === "invoice")?.id : undefined;
  const ref = request.invoiceRef ?? selected ?? null;
  if (ref && ref.toLowerCase() !== selected?.toLowerCase()) {
    const message = await context.db("chatMessages").where({ turnId: context.turnId, role: "user" })
      .first<{ text: string }>("text");
    if (!message?.text.toLowerCase().split(/[^a-z0-9-]+/).includes(ref.toLowerCase())) {
      return { evidence: { type: "invoice-clarification", message: "Provide the exact invoice number or ID." } };
    }
  }
  if (!ref) return { evidence: { type: "invoice-clarification", message: "Choose an invoice or provide its exact invoice number or ID." } };
  const invoice = await readInvoiceForAssistant(context.db, context.authority, ref);
  context.signal.throwIfAborted();
  const invoiceReadEvidence = invoiceChatReadEvidenceSchema.parse({ ids: invoice ? [invoice.id] : [] });
  if (!stageChatEvidence(context.identity, context.turnId, { invoiceReadEvidence })) {
    const saved = await context.db("chatTurns").where({ ...context.identity, id: context.turnId })
      .whereIn("state", ["accepted", "running"]).forUpdate().first<{ invoiceReadEvidence: unknown }>("invoiceReadEvidence");
    if (!saved) throw new Error("Invoice read evidence could not be saved.");
    const previous = saved.invoiceReadEvidence == null
      ? { ids: [] } : invoiceChatReadEvidenceSchema.parse(saved.invoiceReadEvidence);
    const combined = invoiceChatReadEvidenceSchema.parse({
      ids: [...new Set([...previous.ids, ...invoiceReadEvidence.ids])],
    });
    const updated = await context.db("chatTurns").where({ ...context.identity, id: context.turnId })
      .whereIn("state", ["accepted", "running"]).update({ invoiceReadEvidence: JSON.stringify(combined) });
    if (updated !== 1) throw new Error("Invoice read evidence could not be saved.");
  }
  return { evidence: { type: "invoice-read", untrusted: true, invoice,
    instruction: "This is an authorized snapshot, not a payment processor or revenue record. No invoice or delivery was changed." } };
};

export const invoicesPropose: ChatToolHandler = async (context, raw) => {
  try {
    if (invoiceDraftChatProposeSchema.safeParse(raw).success) {
      const ticket = await proposeInvoiceChatDraft(
        context.db, context.identity, context.enabledPermissions, context.turnId, raw, context.signal,
      );
      return { invoiceDraft: ticket, evidence: { type: "invoice-draft-proposal", actionType: ticket.actionType,
        changed: false, instruction: "Only explicit browser confirmation saves this invoice Draft. Reviewed details are browser-only." } };
    }
    if (invoiceConversionChatProposeSchema.safeParse(raw).success) {
      const ticket = await proposeInvoiceChatConversion(
        context.db, context.identity, context.enabledPermissions, context.turnId, raw, context.signal,
      );
      return { invoiceConversion: ticket, evidence: { type: "invoice-conversion-proposal",
        changed: false, instruction: "Only explicit browser confirmation creates an invoice Draft. The reviewed estimate details are browser-only." } };
    }
    if (invoiceSendChatProposeSchema.safeParse(raw).success) {
      const ticket = await proposeInvoiceChatSend(
        context.db, context.identity, context.enabledPermissions, context.turnId, raw, context.signal,
      );
      return { invoiceSend: ticket, evidence: { type: "invoice-send-proposal", invoiceId: ticket.invoiceId,
        changed: false, instruction: "Only explicit browser confirmation queues this email. A queued email is not confirmed delivered. Recipient and paper are browser-only." } };
    }
    if (invoiceIssueChatProposeSchema.safeParse(raw).success) {
      const ticket = await proposeInvoiceChatIssue(
        context.db, context.identity, context.enabledPermissions, context.turnId, raw, context.signal,
      );
      return { invoiceIssue: ticket, evidence: { type: "invoice-issue-proposal", invoiceId: ticket.invoiceId,
        changed: false, instruction: "Only explicit browser confirmation issues this invoice. No email is sent. The reviewed paper is browser-only." } };
    }
    if (invoicePaymentChatProposeSchema.safeParse(raw).success) {
      const ticket = await proposeInvoiceChatPayment(
        context.db, context.identity, context.enabledPermissions, context.turnId, raw, context.signal,
      );
      return {
        invoicePayment: ticket,
        evidence: { type: "invoice-payment-proposal", actionType: ticket.actionType, invoiceId: ticket.invoiceId,
          changed: false, instruction: "Only explicit browser confirmation changes this payment record. The amount, date, reason and customer details are browser-review only. Missing values require a fresh proposal." },
      };
    }
    const ticket = await proposeInvoiceChatVoid(
      context.db, context.identity, context.enabledPermissions, context.turnId, raw, context.signal,
    );
    return {
      invoiceVoid: ticket,
      evidence: {
        type: "invoice-void-proposal", actionType: ticket.actionType, invoiceId: ticket.invoiceId,
        voided: false,
        instruction: "Only explicit browser confirmation can void this invoice. The reason and customer details are browser-review only. If the reason is missing, ask for it and request a fresh review.",
      },
    };
  } catch (error) {
    if (!(error instanceof InvoiceDraftConflictError || error instanceof InvoiceDraftContextError || error instanceof InvoiceDraftValidationError)) throw error;
    return { evidence: { type: "invoice-proposal-unavailable", voided: false, message: error.message } };
  }
};
