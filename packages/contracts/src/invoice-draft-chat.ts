import { z } from "zod";
import { estimateDraftChatPatchSchema } from "./estimate-draft-chat";
import { invoiceChatReferenceSchema } from "./invoice-chat";
import { invoiceDraftEditorContextSchema, invoiceDraftReadResultSchema, invoiceDraftSaveResultSchema, invoiceDraftValuesSchema } from "./invoice-draft";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const patch = estimateDraftChatPatchSchema.omit({ validUntil: true, deposit: true }).extend({
  issueDate: z.union([z.literal(""), z.iso.date()]).nullable(),
  dueDate: z.union([z.literal(""), z.iso.date()]).nullable(),
  recipientName: z.string().max(200).nullable(),
  recipientEmail: z.string().max(254).nullable(),
  serviceAddress: z.string().max(500).nullable(),
  internalNotes: z.string().max(5000).nullable(),
  paymentLink: z.string().max(2048).nullable(),
}).strict();
export const invoiceDraftChatProposeSchema = z.object({
  request: z.object({
    operation: z.enum(["create", "update"]),
    parentType: z.enum(["customer", "lead", "job"]).nullable(),
    parentRef: z.string().max(200).nullable(),
    invoiceRef: invoiceChatReferenceSchema.nullable(),
    changes: patch,
  }).strict(),
}).strict();
export type InvoiceDraftChatInput = z.infer<typeof invoiceDraftChatProposeSchema>["request"];
const ticket = z.object({
  id: z.uuid(), actionType: z.enum(["invoice.create", "invoice.update"]),
  inputHash: hash, authorizationVersion: hash, createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
  state: z.enum(["pending", "confirmed", "cancelled", "superseded", "expired"]),
}).strict();
export const invoiceDraftChatTicketSchema = ticket.refine(value => {
  const duration = Date.parse(value.expiresAt) - Date.parse(value.createdAt);
  return duration > 0 && duration <= 900000;
});
export type InvoiceDraftChatTicket = z.infer<typeof invoiceDraftChatTicketSchema>;
export const invoiceDraftChatBindingSchema = ticket.pick({
  id: true, actionType: true, inputHash: true, authorizationVersion: true,
}).strict();
export const invoiceDraftChatDecisionSchema = z.object({
  workspaceId: z.uuid(), request: invoiceDraftChatBindingSchema, decision: z.enum(["confirm", "cancel"]),
}).strict();
export const invoiceDraftChatViewSchema = z.object({
  ticket: invoiceDraftChatTicketSchema,
  workspaceId: z.uuid(), customerId: z.uuid(),
  parent: invoiceDraftEditorContextSchema.shape.parent.unwrap(),
  members: invoiceDraftEditorContextSchema.shape.members,
  current: invoiceDraftReadResultSchema.nullable(),
  proposed: invoiceDraftValuesSchema,
  receipt: invoiceDraftSaveResultSchema.nullable(),
}).strict().superRefine((view, context) => {
  if (view.parent.customer?.id !== view.customerId ||
      (view.ticket.actionType === "invoice.update") !== (view.current !== null) ||
      (view.ticket.state === "confirmed") !== (view.receipt !== null) ||
      (view.current && (view.current.customerId !== view.customerId ||
        view.current.parentId !== view.parent.id || view.current.parentType !== view.parent.type)) ||
      (view.receipt && view.current && view.receipt.id !== view.current.id)) {
    context.addIssue({ code: "custom", message: "Invoice Draft review does not match its ticket." });
  }
});
export type InvoiceDraftChatView = z.infer<typeof invoiceDraftChatViewSchema>;
export const invoiceDraftChatStoredSchema = z.object({
  view: invoiceDraftChatViewSchema,
  parentVersion: z.number().int().positive(),
  customerVersion: z.number().int().positive(),
  catalogStamp: hash,
}).strict();
export type InvoiceDraftChatStored = z.infer<typeof invoiceDraftChatStoredSchema>;
export const invoiceDraftChatResponseSchema = z.object({ view: invoiceDraftChatViewSchema }).strict();
