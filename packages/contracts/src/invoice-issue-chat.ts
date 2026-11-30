import { z } from "zod";
import { invoiceChatReferenceSchema } from "./invoice-chat";
import { invoiceIssuanceResultSchema, invoiceStaffIssuanceReviewSchema } from "./invoice-issuance";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const invoiceIssueChatProposeSchema = z.object({
  request: z.object({ operation: z.literal("issue"), invoiceRef: invoiceChatReferenceSchema.nullable() }).strict(),
}).strict();
const ticketFields = z.object({
  id: z.uuid(), actionType: z.literal("invoice.issue"), invoiceId: z.uuid(),
  inputHash: hash, authorizationVersion: hash, reviewHash: hash,
  createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  state: z.enum(["pending", "confirmed", "cancelled", "superseded", "expired"]),
}).strict();
export const invoiceIssueChatTicketSchema = ticketFields.refine(ticket => {
  const duration = Date.parse(ticket.expiresAt) - Date.parse(ticket.createdAt);
  return duration > 0 && duration <= 900000;
});
export type InvoiceIssueChatTicket = z.infer<typeof invoiceIssueChatTicketSchema>;
export const invoiceIssueChatBindingSchema = ticketFields.pick({
  id: true, actionType: true, invoiceId: true, inputHash: true, authorizationVersion: true, reviewHash: true,
}).strict();
export const invoiceIssueChatDecisionSchema = z.object({
  workspaceId: z.uuid(), request: invoiceIssueChatBindingSchema, decision: z.enum(["confirm", "cancel"]),
}).strict();
export const invoiceIssueChatViewSchema = z.object({
  ticket: invoiceIssueChatTicketSchema, review: invoiceStaffIssuanceReviewSchema,
  receipt: invoiceIssuanceResultSchema.nullable(),
}).strict().superRefine((view, context) => {
  if (view.ticket.invoiceId !== view.review.invoiceId || view.ticket.reviewHash !== view.review.reviewHash ||
      !view.review.paper || !view.review.canIssue ||
      (view.ticket.state === "confirmed") !== (view.receipt !== null) ||
      (view.receipt && view.receipt.invoiceId !== view.ticket.invoiceId)) {
    context.addIssue({ code: "custom", message: "Invoice issuance review does not match its ticket." });
  }
});
export type InvoiceIssueChatView = z.infer<typeof invoiceIssueChatViewSchema>;
export const invoiceIssueChatStoredSchema = invoiceIssueChatViewSchema;
export type InvoiceIssueChatStored = z.infer<typeof invoiceIssueChatStoredSchema>;
export const invoiceIssueChatResponseSchema = z.object({ view: invoiceIssueChatViewSchema }).strict();
