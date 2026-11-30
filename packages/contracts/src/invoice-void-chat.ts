import { z } from "zod";
import { invoiceChatReferenceSchema } from "./invoice-chat";
import { invoiceVoidReadSchema, invoiceVoidResultSchema } from "./invoice-void";

const hash = z.string().regex(/^[a-f0-9]{64}$/);

export const invoiceVoidChatProposeSchema = z.object({
  request: z.object({
    operation: z.literal("void"),
    invoiceRef: invoiceChatReferenceSchema.nullable(),
    reason: z.string().max(1000).refine(value => value.trim().length > 0).nullable(),
  }).strict(),
}).strict();
export const invoiceVoidChatToolParameters = z.toJSONSchema(invoiceVoidChatProposeSchema, { io: "input", target: "draft-7" });
delete invoiceVoidChatToolParameters.$schema;

const ticketFields = z.object({
  id: z.uuid(), actionType: z.literal("invoice.void"), invoiceId: z.uuid(),
  inputHash: hash, authorizationVersion: hash, snapshotHash: hash,
  createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  state: z.enum(["pending", "confirmed", "cancelled", "superseded", "expired"]),
}).strict();
export const invoiceVoidChatTicketSchema = ticketFields.refine(ticket => {
  const duration = Date.parse(ticket.expiresAt) - Date.parse(ticket.createdAt);
  return duration > 0 && duration <= 900000;
});
export type InvoiceVoidChatTicket = z.infer<typeof invoiceVoidChatTicketSchema>;

export const invoiceVoidChatBindingSchema = ticketFields.pick({
  id: true, actionType: true, invoiceId: true, inputHash: true, authorizationVersion: true, snapshotHash: true,
}).strict();
export const invoiceVoidChatDecisionSchema = z.object({
  workspaceId: z.uuid(), request: invoiceVoidChatBindingSchema, decision: z.enum(["confirm", "cancel"]),
}).strict();
export const invoiceVoidChatViewSchema = z.object({
  ticket: invoiceVoidChatTicketSchema,
  invoice: invoiceVoidReadSchema,
  reason: z.string().max(1000),
  receipt: invoiceVoidResultSchema.nullable(),
}).strict().superRefine((view, context) => {
  if (view.ticket.invoiceId !== view.invoice.invoiceId ||
      view.ticket.snapshotHash !== view.invoice.snapshotHash ||
      (view.ticket.state === "confirmed") !== (view.receipt !== null) ||
      (view.receipt && view.receipt.invoiceId !== view.ticket.invoiceId)) {
    context.addIssue({ code: "custom", message: "Invoice void review does not match its ticket." });
  }
});
export type InvoiceVoidChatView = z.infer<typeof invoiceVoidChatViewSchema>;
export const invoiceVoidChatStoredSchema = invoiceVoidChatViewSchema;
export type InvoiceVoidChatStored = z.infer<typeof invoiceVoidChatStoredSchema>;
export const invoiceVoidChatResponseSchema = z.object({ view: invoiceVoidChatViewSchema }).strict();
