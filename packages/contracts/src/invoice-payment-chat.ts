import { z } from "zod";
import { invoiceChatReferenceSchema } from "./invoice-chat";
import { invoicePaymentMutationResultSchema, invoicePaymentReadSchema } from "./invoice-payment";
import { invoiceVoidChatProposeSchema } from "./invoice-void-chat";
import { invoiceIssueChatProposeSchema } from "./invoice-issue-chat";
import { invoiceSendChatProposeSchema } from "./invoice-send-chat";
import { invoiceConversionChatProposeSchema } from "./invoice-conversion-chat";
import { invoiceDraftChatProposeSchema } from "./invoice-draft-chat";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const quotedAmount = z.string().regex(/^\$?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/).max(20);
export const invoicePaymentChatProposeSchema = z.object({
  request: z.union([
    z.object({ operation: z.literal("record"), invoiceRef: invoiceChatReferenceSchema.nullable(),
      paymentDate: z.iso.date().nullable(), amount: quotedAmount.nullable() }).strict(),
    z.object({ operation: z.literal("reverse"), invoiceRef: invoiceChatReferenceSchema.nullable(),
      reason: z.string().max(1000).refine(value => value.trim().length > 0).nullable() }).strict(),
  ]),
}).strict();
export const invoicePaymentChatToolParameters = z.toJSONSchema(invoicePaymentChatProposeSchema, { io: "input", target: "draft-7" });
delete invoicePaymentChatToolParameters.$schema;
export const invoiceActionChatProposeSchema = z.object({
  request: z.union([invoiceVoidChatProposeSchema.shape.request, ...invoicePaymentChatProposeSchema.shape.request.options,
    invoiceIssueChatProposeSchema.shape.request, invoiceSendChatProposeSchema.shape.request,
    invoiceConversionChatProposeSchema.shape.request, invoiceDraftChatProposeSchema.shape.request]),
}).strict();
export const invoiceActionChatToolParameters = z.toJSONSchema(invoiceActionChatProposeSchema, { io: "input", target: "draft-7" });
delete invoiceActionChatToolParameters.$schema;

const ticketFields = z.object({
  id: z.uuid(), actionType: z.enum(["invoice.payment.record", "invoice.payment.reverse"]), invoiceId: z.uuid(),
  inputHash: hash, authorizationVersion: hash, snapshotHash: hash,
  createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  state: z.enum(["pending", "confirmed", "cancelled", "superseded", "expired"]),
}).strict();
export const invoicePaymentChatTicketSchema = ticketFields.refine(ticket => {
  const duration = Date.parse(ticket.expiresAt) - Date.parse(ticket.createdAt);
  return duration > 0 && duration <= 900000;
});
export type InvoicePaymentChatTicket = z.infer<typeof invoicePaymentChatTicketSchema>;
export const invoicePaymentChatBindingSchema = ticketFields.pick({
  id: true, actionType: true, invoiceId: true, inputHash: true, authorizationVersion: true, snapshotHash: true,
}).strict();
export const invoicePaymentChatDecisionSchema = z.object({
  workspaceId: z.uuid(), request: invoicePaymentChatBindingSchema, decision: z.enum(["confirm", "cancel"]),
}).strict();
export const invoicePaymentChatViewSchema = z.object({
  ticket: invoicePaymentChatTicketSchema, invoice: invoicePaymentReadSchema,
  paymentDate: z.iso.date().nullable(), amount: quotedAmount.nullable(),
  reason: z.string().max(1000).nullable(), receipt: invoicePaymentMutationResultSchema.nullable(),
}).strict().superRefine((view, context) => {
  if (view.ticket.invoiceId !== view.invoice.invoiceId ||
      view.ticket.snapshotHash !== view.invoice.snapshotHash ||
      (view.ticket.state === "confirmed") !== (view.receipt !== null) ||
      (view.receipt && (view.receipt.invoiceId !== view.ticket.invoiceId ||
        view.receipt.action !== (view.ticket.actionType === "invoice.payment.record" ? "recorded" : "reversed"))) ||
      (view.ticket.actionType === "invoice.payment.record" && view.reason !== null) ||
      (view.ticket.actionType === "invoice.payment.reverse" && (view.paymentDate !== null || view.amount !== null))) {
    context.addIssue({ code: "custom", message: "Invoice payment review does not match its ticket." });
  }
});
export type InvoicePaymentChatView = z.infer<typeof invoicePaymentChatViewSchema>;
export const invoicePaymentChatStoredSchema = invoicePaymentChatViewSchema;
export type InvoicePaymentChatStored = z.infer<typeof invoicePaymentChatStoredSchema>;
export const invoicePaymentChatResponseSchema = z.object({ view: invoicePaymentChatViewSchema }).strict();
