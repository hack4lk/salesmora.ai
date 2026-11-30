import { z } from "zod";
import { invoiceChatReferenceSchema } from "./invoice-chat";
import { invoiceDeliveryQueueResultSchema, invoiceDeliveryReadSchema, invoiceIssuedStaffReadSchema } from "./invoice-issuance";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const invoiceSendChatProposeSchema = z.object({
  request: z.object({ operation: z.literal("send"), invoiceRef: invoiceChatReferenceSchema.nullable(),
    recipientEmail: z.email().max(254).nullable() }).strict(),
}).strict();
const ticketFields = z.object({
  id: z.uuid(), actionType: z.literal("invoice.send"), invoiceId: z.uuid(),
  inputHash: hash, authorizationVersion: hash, snapshotHash: hash,
  createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  state: z.enum(["pending", "confirmed", "cancelled", "superseded", "expired"]),
}).strict();
export const invoiceSendChatTicketSchema = ticketFields.refine(ticket => {
  const duration = Date.parse(ticket.expiresAt) - Date.parse(ticket.createdAt);
  return duration > 0 && duration <= 900000;
});
export type InvoiceSendChatTicket = z.infer<typeof invoiceSendChatTicketSchema>;
export const invoiceSendChatBindingSchema = ticketFields.pick({
  id: true, actionType: true, invoiceId: true, inputHash: true, authorizationVersion: true, snapshotHash: true,
}).strict();
export const invoiceSendChatDecisionSchema = z.object({
  workspaceId: z.uuid(), request: invoiceSendChatBindingSchema, decision: z.enum(["confirm", "cancel"]),
}).strict();
export const invoiceSendChatViewSchema = z.object({
  ticket: invoiceSendChatTicketSchema, invoice: invoiceIssuedStaffReadSchema, delivery: invoiceDeliveryReadSchema,
  recipientEmail: z.email().max(254), receipt: invoiceDeliveryQueueResultSchema.nullable(),
}).strict().superRefine((view, context) => {
  if (view.ticket.invoiceId !== view.invoice.invoiceId || view.ticket.invoiceId !== view.delivery.invoiceId ||
      view.ticket.snapshotHash !== view.invoice.snapshotHash || !view.delivery.canSend ||
      (view.ticket.state === "confirmed") !== (view.receipt !== null)) {
    context.addIssue({ code: "custom", message: "Invoice delivery review does not match its ticket." });
  }
});
export type InvoiceSendChatView = z.infer<typeof invoiceSendChatViewSchema>;
export const invoiceSendChatStoredSchema = invoiceSendChatViewSchema;
export type InvoiceSendChatStored = z.infer<typeof invoiceSendChatStoredSchema>;
export const invoiceSendChatResponseSchema = z.object({ view: invoiceSendChatViewSchema }).strict();
