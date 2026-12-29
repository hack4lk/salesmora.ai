import { z } from "zod";
import { estimateDraftValuesSchema } from "./estimate";

const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
const cents = z.number().int().nonnegative();
const version = z.number().int().positive();
const changeOrder = z.object({
  id: z.uuid(), number: z.string().min(1), title: z.string().min(1),
  deltaCents: z.number().int(), depositReviewRequired: z.boolean(),
}).strict();
const totals = {
  originalTotalCents: cents, acceptedDeltaCents: z.number().int(), agreedTotalCents: cents,
};
const coverage = z.enum(["included", "separate"]);
export const invoiceChangeOrderSelectionsSchema = z.record(z.uuid(), coverage);
export const invoiceChangeOrderConversionViewSchema = z.object({
  kind: z.literal("conversion"), ...totals, orders: z.array(changeOrder),
}).strict();

export const invoiceChangeOrderCoverageQuerySchema = z.object({ workspaceId: z.uuid(), invoiceId: z.uuid() }).strict();
const binding = { draftVersion: version, acceptedSetVersion: fingerprint, selections: invoiceChangeOrderSelectionsSchema };
export const invoiceAgreedPricingSchema = estimateDraftValuesSchema.pick({ items: true, totals: true });
export type InvoiceAgreedPricing = z.infer<typeof invoiceAgreedPricingSchema>;
export const confirmInvoiceChangeOrderCoverageSchema = invoiceChangeOrderCoverageQuerySchema.extend({
  ...binding, submissionId: z.uuid(),
}).strict();
export const invoiceChangeOrderConfirmationSchema = z.object({ id: z.uuid(), ...binding }).strict();
export const invoiceChangeOrderBillingReviewSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("draft"), ...totals, orders: z.array(changeOrder), invoiceTotalCents: cents.nullable(),
    draftVersion: version, acceptedSetVersion: fingerprint, canConfirm: z.boolean(),
    selections: invoiceChangeOrderSelectionsSchema, confirmation: invoiceChangeOrderConfirmationSchema.optional(),
    agreedPricing: invoiceAgreedPricingSchema,
    pricingStatus: z.enum(["current", "prior-agreement", "edited"]),
  }).strict(),
  z.object({
    kind: z.literal("issued"), ...totals, invoiceTotalCents: cents, recordedPaymentCents: cents.optional(),
    orders: z.array(changeOrder.extend({ disposition: z.enum(["included", "separate", "after-issue"]) })),
  }).strict(),
]);
