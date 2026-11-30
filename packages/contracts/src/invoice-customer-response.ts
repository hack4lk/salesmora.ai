import { z } from "zod";

export const invoiceCustomerResponseStatusSchema = z.enum(["awaiting", "accepted", "declined"]);
export const invoiceCustomerResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("awaiting"), respondedAt: z.null(), reason: z.literal(""),
  }).strict(),
  z.object({
    status: z.literal("accepted"), respondedAt: z.iso.datetime(), reason: z.literal(""),
  }).strict(),
  z.object({
    status: z.literal("declined"), respondedAt: z.iso.datetime(), reason: z.string().max(2000),
  }).strict(),
]);
export type InvoiceCustomerResponse = z.infer<typeof invoiceCustomerResponseSchema>;

export const invoiceCustomerDecisionRequestSchema = z.object({
  expectedSnapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  decision: z.enum(["accepted", "declined"]),
  reason: z.string().trim().max(2000),
}).strict().refine(value => value.decision !== "accepted" || value.reason === "", {
  path: ["reason"], message: "Acceptance cannot include a decline reason.",
});
export type InvoiceCustomerDecisionRequest = z.infer<typeof invoiceCustomerDecisionRequestSchema>;

export const invoiceStaffDecisionRequestSchema = invoiceCustomerDecisionRequestSchema.safeExtend({
  workspaceId: z.uuid(), invoiceId: z.uuid(),
});

export const invoiceStaffDecisionReviewSchema = z.object({
  invoiceId: z.uuid(),
  snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  canRecordResponse: z.boolean(),
  customerResponse: invoiceCustomerResponseSchema,
  recordedBy: z.discriminatedUnion("source", [
    z.object({ source: z.literal("customer"), name: z.null() }).strict(),
    z.object({ source: z.literal("staff"), name: z.string().min(1).max(200) }).strict(),
  ]).nullable(),
}).strict().refine(value => (value.customerResponse.status === "awaiting") === (value.recordedBy === null));
