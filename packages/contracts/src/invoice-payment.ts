import { z } from "zod";

const invoicePaymentHistoryBaseSchema = z.object({
  id: z.uuid(),
  amountCents: z.number().int().positive().max(100_000_000_000),
  date: z.iso.date(),
  actor: z.string().trim().min(1).max(200),
});

export const invoicePaymentHistoryEntrySchema = z.discriminatedUnion("action", [
  invoicePaymentHistoryBaseSchema.extend({
    action: z.literal("recorded"),
  }).strict(),
  invoicePaymentHistoryBaseSchema.extend({
    action: z.literal("reversed"),
    reason: z.string().trim().min(1).max(1000),
  }).strict(),
]);
export type InvoicePaymentHistoryEntry = z.infer<typeof invoicePaymentHistoryEntrySchema>;

export const invoicePaymentReadQuerySchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
}).strict();

export const invoicePaymentReadSchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
  snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  status: z.enum(["unpaid", "overdue", "paid", "noPaymentRequired", "void"]),
  invoiceNumber: z.string().min(1).max(120),
  customerName: z.string().trim().min(1).max(200),
  issueDate: z.iso.date(),
  dueDate: z.iso.date(),
  totalCents: z.number().int().nonnegative().max(100_000_000_000),
  defaultPaymentDate: z.iso.date(),
  currentPaymentId: z.uuid().nullable(),
  paymentDate: z.iso.date().nullable(),
  recordedBy: z.string().trim().min(1).max(200).nullable(),
  history: z.array(invoicePaymentHistoryEntrySchema),
  canManagePayments: z.boolean(),
}).strict().superRefine((invoice, context) => {
  const zeroTotal = invoice.totalCents === 0;
  if (invoice.status !== "void" && (invoice.status === "noPaymentRequired") !== zeroTotal) {
    context.addIssue({
      code: "custom",
      path: ["status"],
      message: "Invoice payment status does not match its total.",
    });
  }
  const isPaid = invoice.status === "paid";
  if (invoice.status === "void" && invoice.canManagePayments) {
    context.addIssue({ code: "custom", path: ["canManagePayments"], message: "Void invoices cannot be paid." });
  }
  const activePaymentFieldCount = [
    invoice.currentPaymentId,
    invoice.paymentDate,
    invoice.recordedBy,
  ].filter(value => value !== null).length;
  if ((isPaid && activePaymentFieldCount !== 3) ||
      (!isPaid && activePaymentFieldCount !== 0)) {
    context.addIssue({
      code: "custom",
      path: ["currentPaymentId"],
      message: "Active payment details must match the invoice status.",
    });
  }
});
export type InvoicePaymentRead = z.infer<typeof invoicePaymentReadSchema>;

const invoicePaymentCommandBaseSchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
  expectedSnapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export const recordInvoicePaymentSchema = invoicePaymentCommandBaseSchema.extend({
  action: z.literal("record"),
  paymentDate: z.iso.date(),
}).strict();
export const reverseInvoicePaymentSchema = invoicePaymentCommandBaseSchema.extend({
  action: z.literal("reverse"),
  expectedPaymentId: z.uuid(),
  reason: z.string().trim().min(1).max(1000),
}).strict();
export const invoicePaymentMutationSchema = z.discriminatedUnion("action", [
  recordInvoicePaymentSchema,
  reverseInvoicePaymentSchema,
]);
export type InvoicePaymentMutation = z.infer<typeof invoicePaymentMutationSchema>;

export const invoicePaymentMutationResultSchema = z.object({
  action: z.enum(["recorded", "reversed"]),
  invoiceId: z.uuid(),
  eventId: z.uuid(),
}).strict();
export type InvoicePaymentMutationResult = z.infer<typeof invoicePaymentMutationResultSchema>;
