import { z } from "zod";

export const invoiceVoidQuerySchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
}).strict();

export const invoiceVoidReadSchema = invoiceVoidQuerySchema.extend({
  snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  status: z.enum(["unpaid", "overdue", "noPaymentRequired", "paid", "void"]),
  invoiceNumber: z.string().min(1).max(120),
  invoiceName: z.string().min(1).max(200),
  customerName: z.string().trim().min(1).max(200),
  issueDate: z.iso.date(),
  totalCents: z.number().int().nonnegative().max(100_000_000_000),
  canVoid: z.boolean(),
}).strict().refine(invoice => invoice.status === "void" ||
  (invoice.status === "noPaymentRequired") === (invoice.totalCents === 0), {
  path: ["status"], message: "Invoice status does not match its total.",
});

export const invoiceVoidCommandSchema = invoiceVoidQuerySchema.extend({
  expectedSnapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  reason: z.string().trim().min(1).max(1000),
}).strict();

export const invoiceVoidResultSchema = z.object({
  invoiceId: z.uuid(),
  state: z.literal("void"),
}).strict();
