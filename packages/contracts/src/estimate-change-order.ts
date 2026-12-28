import { z } from "zod";
import { estimateAdjustmentSchema, estimateIdSchema } from "./estimate";
import { estimateRecordedDecisionSchema } from "./estimate-decision";
import { estimateEmailDestinationSchema, estimatePaperContentSchema } from "./estimate-sharing";

const cents = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const signedCents = z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);
const scopeItemId = z.string().trim().min(1).max(128);
const itemSchema = estimatePaperContentSchema.shape.items.element;

export const estimateChangeOrderBasisSchema = z.object({
  estimateId: estimateIdSchema,
  estimateRevision: z.number().int().positive(),
  estimateSnapshotId: z.uuid(),
  agreementVersion: z.number().int().nonnegative(),
}).strict();
export type EstimateChangeOrderBasis = z.infer<typeof estimateChangeOrderBasisSchema>;

const operationFields = { id: z.uuid() };
const removalFields = {
  sourceItemId: z.union([z.literal(""), scopeItemId]),
  affectedQuantity: z.string().trim().max(30),
};
export const estimateChangeOrderLineSchema = z.discriminatedUnion("kind", [
  z.object({ ...operationFields, kind: z.literal("add"), item: itemSchema }).strict(),
  z.object({ ...operationFields, kind: z.literal("remove"), ...removalFields }).strict(),
  z.object({ ...operationFields, kind: z.literal("replace"), ...removalFields, item: itemSchema }).strict(),
]);
export type EstimateChangeOrderLine = z.infer<typeof estimateChangeOrderLineSchema>;

export const estimateChangeOrderDraftSchema = z.object({
  basis: estimateChangeOrderBasisSchema,
  title: z.string().trim().max(100),
  reason: z.string().trim().max(250),
  scope: z.string().trim().max(2000),
  validUntil: z.union([z.literal(""), z.iso.date()]),
  internalNotes: z.string().trim().max(5000),
  lines: z.array(estimateChangeOrderLineSchema).max(100),
}).strict();
export type EstimateChangeOrderDraft = z.infer<typeof estimateChangeOrderDraftSchema>;

const mutationFields = { workspaceId: z.uuid(), estimateId: estimateIdSchema, submissionId: z.uuid() };
const orderFields = { orderId: z.uuid(), expectedVersion: z.number().int().positive() };
export const createEstimateChangeOrderDraftSchema = z.object({ ...mutationFields, draft: estimateChangeOrderDraftSchema }).strict();
export const updateEstimateChangeOrderDraftSchema = z.object({
  ...mutationFields, ...orderFields, draft: estimateChangeOrderDraftSchema,
}).strict();
const shareFields = { ...mutationFields, ...orderFields, reviewHash: z.string().regex(/^[0-9a-f]{64}$/) };
export const publishEstimateChangeOrderSchema = z.object({ ...shareFields, mode: z.literal("publish") }).strict();
export const shareEstimateChangeOrderSchema = z.discriminatedUnion("mode", [
  publishEstimateChangeOrderSchema,
  z.object({ ...shareFields, ...estimateEmailDestinationSchema.shape, mode: z.literal("send") }).strict(),
]);

const { outcome, ...decisionDetails } = estimateRecordedDecisionSchema.shape;
const decisionFields = { ...mutationFields, ...orderFields, ...decisionDetails, snapshotHash: shareFields.reviewHash };
export const recordEstimateChangeOrderDecisionSchema = z.discriminatedUnion("mode", [
  z.object({ ...decisionFields, mode: z.literal("record"), outcome }).strict(),
  z.object({ ...decisionFields, mode: z.literal("correct"), previousDecisionId: z.uuid(),
    reason: z.string().max(500).trim().min(1) }).strict(),
]);

/** The copy requirements for review and sharing are separate from draft persistence. */
export const estimateChangeOrderShareableDraftSchema = estimateChangeOrderDraftSchema.extend({
  title: estimateChangeOrderDraftSchema.shape.title.min(1),
  reason: estimateChangeOrderDraftSchema.shape.reason.min(1),
  scope: estimateChangeOrderDraftSchema.shape.scope.min(1),
}).strict();

export const estimateChangeOrderAgreedItemSchema = itemSchema.extend({ id: scopeItemId }).strict();
export type EstimateChangeOrderAgreedItem = z.infer<typeof estimateChangeOrderAgreedItemSchema>;

export const estimateChangeOrderAgreementSchema = z.object({
  basis: estimateChangeOrderBasisSchema,
  items: z.array(estimateChangeOrderAgreedItemSchema).max(100),
  discount: estimateAdjustmentSchema,
  taxRate: estimatePaperContentSchema.shape.taxRate,
  originalTotalCents: cents,
  originalDepositCents: cents,
  agreedTotalCents: cents,
}).strict();
export type EstimateChangeOrderAgreement = z.infer<typeof estimateChangeOrderAgreementSchema>;

const changeOrderAmountsSchema = z.object({
  subtotalCents: cents,
  discountCents: cents,
  taxCents: cents,
  totalCents: cents,
}).strict().refine(amounts => amounts.discountCents <= amounts.subtotalCents &&
  amounts.totalCents === amounts.subtotalCents - amounts.discountCents + amounts.taxCents);
export type EstimateChangeOrderAmounts = z.infer<typeof changeOrderAmountsSchema>;

export const estimateChangeOrderDocumentSchema = z.object({
  number: z.string().trim().min(1).max(80),
  estimateNumber: z.string().trim().min(1).max(80),
  estimateRevision: estimateChangeOrderBasisSchema.shape.estimateRevision,
  title: estimateChangeOrderShareableDraftSchema.shape.title,
  business: estimatePaperContentSchema.shape.business.omit({ logoPath: true, requireServiceAddress: true }).strict(),
  recipientName: z.string().trim().min(1).max(200),
  validUntil: z.iso.date().nullable(),
  reason: estimateChangeOrderShareableDraftSchema.shape.reason,
  scope: estimateChangeOrderShareableDraftSchema.shape.scope,
  lines: z.array(z.object({
    id: z.uuid(),
    kind: z.enum(["add", "remove", "replace"]),
    description: z.string().trim().min(1).max(600),
    subtotalDeltaCents: signedCents,
  }).strict()).max(100),
  originalTotalCents: cents,
  before: changeOrderAmountsSchema,
  after: changeOrderAmountsSchema,
  deltaCents: signedCents,
}).strict().refine(document => document.deltaCents === document.after.totalCents - document.before.totalCents &&
  document.lines.reduce((sum, line) => sum + BigInt(line.subtotalDeltaCents), 0n) ===
    BigInt(document.after.subtotalCents) - BigInt(document.before.subtotalCents));
export type EstimateChangeOrderDocument = z.infer<typeof estimateChangeOrderDocumentSchema>;

const changeOrderReadStatus = z.enum(["draft", "sent", "published", "accepted", "declined", "expired", "withdrawn"]);
const changeOrderReadFields = {
  id: z.uuid(), number: z.string().min(1), version: z.number().int().positive(), status: changeOrderReadStatus,
};
const recordedChangeOrderDecisionSchema = estimateRecordedDecisionSchema.extend({ id: z.uuid() }).strict();
export const estimateChangeOrderDecisionHistorySchema = z.object({
  events: z.array(z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("shared"), id: z.uuid() }).strict(),
    z.object({ kind: z.literal("recorded"), id: z.uuid(), decision: recordedChangeOrderDecisionSchema }).strict(),
    z.object({ kind: z.literal("corrected"), id: z.uuid(), decision: recordedChangeOrderDecisionSchema, reason: z.string().min(1) }).strict(),
  ])).max(26),
  nextCursor: z.number().int().positive().nullable(),
}).strict();
export type EstimateChangeOrderDecisionHistoryPage = z.infer<typeof estimateChangeOrderDecisionHistorySchema>;
export const estimateChangeOrderDecisionReviewSchema = z.object({
  order: z.object({ ...changeOrderReadFields, status: changeOrderReadStatus.exclude(["draft"]),
    title: z.string().min(1), estimateNumber: z.string().min(1), recipient: z.string(),
    agreedBeforeCents: cents, proposedDeltaCents: signedCents, proposedTotalCents: cents,
  }).strict(),
  snapshotHash: shareFields.reviewHash, today: z.iso.date(), timezone: z.string().min(1),
  canDecide: z.boolean(), canCorrectDecision: z.boolean(), decision: recordedChangeOrderDecisionSchema.nullable(),
  agreement: z.object({ originalTotalCents: cents, agreedTotalCents: cents, acceptedDeltaCents: signedCents,
    version: z.number().int().nonnegative() }).strict(),
  depositReview: z.object({ quotedDepositCents: cents, differenceCents: cents }).strict().nullable(),
  needsBillingReview: z.boolean(), history: estimateChangeOrderDecisionHistorySchema,
}).strict();
export type EstimateChangeOrderDecisionReview = z.infer<typeof estimateChangeOrderDecisionReviewSchema>;
export const estimateChangeOrderDecisionReceiptSchema = z.object({
  orderId: z.uuid(), number: z.string().min(1), version: z.number().int().positive(), decision: recordedChangeOrderDecisionSchema,
}).strict();
export const estimateChangeOrderListSchema = z.object({
  canCreate: z.boolean(), originalTotalCents: cents, acceptedDeltaCents: signedCents, agreedTotalCents: cents,
  orders: z.array(z.object({ ...changeOrderReadFields, title: z.string(), deltaCents: signedCents.nullable(),
    proposedTotalCents: cents.nullable(), decisionDate: z.iso.date().nullable() }).strict()),
}).strict();
export const estimateChangeOrderEditorSourceSchema = z.object({
  agreement: estimateChangeOrderAgreementSchema, estimateNumber: z.string().min(1), customerName: z.string(),
  sourceOrderNumbers: z.record(z.uuid(), z.string().min(1)), today: z.iso.date(),
}).strict();
export type EstimateChangeOrderEditorSource = z.infer<typeof estimateChangeOrderEditorSourceSchema>;
export const estimateChangeOrderEditorReadSchema = z.discriminatedUnion("state", [
  z.object({ ...changeOrderReadFields, state: z.literal("draft"), status: z.literal("draft"), canEdit: z.boolean(),
    editor: estimateChangeOrderEditorSourceSchema, draft: estimateChangeOrderDraftSchema,
    document: estimateChangeOrderDocumentSchema.nullable(), sharingIssue: z.string().nullable(), canShare: z.boolean(),
    reviewHash: shareFields.reviewHash.nullable(), canEmail: z.boolean(), recipientEmail: z.string().max(254) }).strict(),
  z.object({ ...changeOrderReadFields, state: z.literal("shared"), document: estimateChangeOrderDocumentSchema,
    delivery: z.enum(["not-sent", "queued", "sent", "failed", "cancelled"]), linkAvailable: z.boolean(),
    decisionReview: estimateChangeOrderDecisionReviewSchema }).strict(),
]);
export type EstimateChangeOrderEditorRead = z.infer<typeof estimateChangeOrderEditorReadSchema>;
export const estimateChangeOrderDraftReceiptSchema = z.object({
  orderId: z.uuid(), number: z.string().min(1), version: z.number().int().positive(), status: z.literal("draft"),
}).strict();
export const estimateChangeOrderShareReceiptSchema = estimateChangeOrderDraftReceiptSchema.extend({ status: z.enum(["published", "sent"]) }).strict();
export const estimateChangeOrderLinkResultSchema = z.object({ path: z.string().regex(/^\/e\/change-order\/[A-Za-z0-9_-]{43}$/) }).strict();
