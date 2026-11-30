import { z } from "zod";
import { invoiceConversionResultSchema, invoiceConversionReviewSchema } from "./invoice-draft";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const invoiceConversionChatProposeSchema = z.object({
  request: z.object({
    operation: z.literal("convert"),
    estimateRef: z.union([z.uuid(), z.string().regex(/^EST-\d{4,}$/i).max(64)]),
  }).strict(),
}).strict();
const ticketFields = z.object({
  id: z.uuid(), actionType: z.literal("invoice.convert"), estimateId: z.uuid(),
  inputHash: hash, authorizationVersion: hash, snapshotHash: hash,
  createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  state: z.enum(["pending", "confirmed", "cancelled", "superseded", "expired"]),
}).strict();
export const invoiceConversionChatTicketSchema = ticketFields.refine(ticket => {
  const duration = Date.parse(ticket.expiresAt) - Date.parse(ticket.createdAt);
  return duration > 0 && duration <= 900000;
});
export type InvoiceConversionChatTicket = z.infer<typeof invoiceConversionChatTicketSchema>;
export const invoiceConversionChatBindingSchema = ticketFields.pick({
  id: true, actionType: true, estimateId: true, inputHash: true, authorizationVersion: true, snapshotHash: true,
}).strict();
export const invoiceConversionChatDecisionSchema = z.object({
  workspaceId: z.uuid(), request: invoiceConversionChatBindingSchema, decision: z.enum(["confirm", "cancel"]),
}).strict();
export const invoiceConversionChatViewSchema = z.object({
  ticket: invoiceConversionChatTicketSchema, review: invoiceConversionReviewSchema,
  receipt: invoiceConversionResultSchema.nullable(),
}).strict().superRefine((view, context) => {
  if (view.ticket.estimateId !== view.review.estimateId || view.ticket.snapshotHash !== view.review.snapshotHash ||
      (view.ticket.state === "confirmed") !== (view.receipt !== null) ||
      view.receipt?.state === "cancelled") {
    context.addIssue({ code: "custom", message: "Invoice conversion review does not match its ticket." });
  }
});
export type InvoiceConversionChatView = z.infer<typeof invoiceConversionChatViewSchema>;
export const invoiceConversionChatStoredSchema = invoiceConversionChatViewSchema;
export type InvoiceConversionChatStored = z.infer<typeof invoiceConversionChatStoredSchema>;
export const invoiceConversionChatResponseSchema = z.object({ view: invoiceConversionChatViewSchema }).strict();
