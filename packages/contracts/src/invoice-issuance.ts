import { z } from "zod";
import { estimatePaperAmountsSchema, estimatePaperContentSchema } from "./estimate-sharing";
import { publicLinkTokenSchema } from "./public-sharing";
import { estimatePaymentLinkSchema } from "./estimate";
import { squarePaymentUrl } from "./square-integration";
import { invoiceCustomerResponseSchema } from "./invoice-customer-response";

/** The reviewed paper omits the invoice number, which is allocated only at issuance. */
export const invoiceIssuanceContentSchema = estimatePaperContentSchema.omit({
  number: true, revision: true, estimateDate: true, validUntil: true, relatedRecord: true, deposit: true,
}).extend({
  issueDate: z.iso.date(),
  dueDate: z.iso.date(),
}).strict();
export type InvoiceIssuanceContent = z.infer<typeof invoiceIssuanceContentSchema>;

export const invoiceIssuedContentSchema = invoiceIssuanceContentSchema.extend({
  number: z.string().min(1).max(80),
}).strict();

export const invoiceIssuanceAmountsSchema = estimatePaperAmountsSchema.omit({
  depositCents: true, balanceCents: true,
}).strict();

export const invoiceIssuanceReviewPaperSchema = z.object({
  formatVersion: z.literal(1),
  content: invoiceIssuanceContentSchema,
  amounts: invoiceIssuanceAmountsSchema,
}).strict();
export type InvoiceIssuanceReviewPaper = z.infer<typeof invoiceIssuanceReviewPaperSchema>;

export const invoiceIssuanceReviewQuerySchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
}).strict();
export const invoiceIssuanceReviewLogoQuerySchema = invoiceIssuanceReviewQuerySchema.extend({
  version: z.number().int().positive(),
  reviewHash: z.string().regex(/^[0-9a-f]{64}$/),
}).strict();
const reviewFields = {
  version: z.number().int().positive(),
  issueDate: z.iso.date(),
  dueDate: z.union([z.literal(""), z.iso.date()]),
  canIssue: z.boolean(),
  issues: z.array(z.string()),
  paper: invoiceIssuanceReviewPaperSchema.nullable(),
  reviewHash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
};
export const invoiceIssuanceReviewSchema = invoiceIssuanceReviewQuerySchema.extend(reviewFields).strict().refine(value =>
  (value.paper === null && value.reviewHash === null) ||
  (value.paper !== null && value.reviewHash !== null && value.issues.length === 0 &&
    value.paper.content.issueDate === value.issueDate && value.paper.content.dueDate === value.dueDate));

export const invoiceIssuedSnapshotSchema = z.object({
  formatVersion: z.literal(1),
  content: invoiceIssuedContentSchema,
  amounts: invoiceIssuanceAmountsSchema,
}).strict();
export type InvoiceIssuedSnapshot = z.infer<typeof invoiceIssuedSnapshotSchema>;

const staffBusiness = estimatePaperContentSchema.shape.business.extend({ logoPath: z.string().nullable() }).strict();
const staffReviewContent = invoiceIssuanceContentSchema.extend({ business: staffBusiness }).strict();
const staffIssuedContent = invoiceIssuedContentSchema.extend({ business: staffBusiness }).strict();
const staffReviewPaper = invoiceIssuanceReviewPaperSchema.extend({ content: staffReviewContent }).strict();
const staffIssuedPaper = invoiceIssuedSnapshotSchema.extend({ content: staffIssuedContent }).strict();

export const invoiceDraftPaperContentSchema = invoiceIssuanceContentSchema.extend({
  issueDate: z.union([z.literal(""), z.iso.date()]),
  dueDate: z.union([z.literal(""), z.iso.date()]),
}).strict();
export const invoicePreviewLogoQuerySchema = invoiceIssuanceReviewQuerySchema.extend({ fileId: z.uuid() }).strict();
export const invoicePreviewReadSchema = z.object({
  invoiceId: z.uuid(),
  source: z.discriminatedUnion("state", [
    z.object({
      state: z.literal("draft"),
      content: invoiceDraftPaperContentSchema.extend({ business: staffBusiness }).strict(),
    }).strict(),
    z.object({
      state: z.literal("issued"), number: z.string().min(1).max(80),
      content: staffIssuedContent, amounts: invoiceIssuanceAmountsSchema,
    }).strict(),
  ]),
}).strict().refine(value => {
  const { source, invoiceId } = value;
  const path = source.content.business.logoPath;
  if (source.state === "issued") return source.number === source.content.number &&
    (path === null || path === `/api/invoices/${invoiceId}/logo`);
  if (path === null) return true;
  const prefix = `/api/invoices/${invoiceId}/preview-logo/`;
  return path.startsWith(prefix) && z.uuid().safeParse(path.slice(prefix.length)).success;
});
export type InvoicePreviewRead = z.infer<typeof invoicePreviewReadSchema>;

export const invoiceStaffIssuanceReviewSchema = invoiceIssuanceReviewQuerySchema.extend({
  ...reviewFields, paper: staffReviewPaper.nullable(), squareCheckoutRevision: z.uuid().optional(),
}).strict().refine(value => {
  if (!value.paper) return value.reviewHash === null;
  const { logoPath } = value.paper.content.business;
  return value.reviewHash !== null && value.issues.length === 0 &&
    value.paper.content.issueDate === value.issueDate && value.paper.content.dueDate === value.dueDate &&
    (logoPath === null || logoPath === `/api/invoices/${value.invoiceId}/review-logo?version=${value.version}&reviewHash=${value.reviewHash}`);
});

export const invoiceIssuedStaffReadSchema = z.object({
  invoiceId: z.uuid(),
  paper: staffIssuedPaper,
  squareCheckoutStatus: z.enum(["queued", "ready", "failed", "cancelled"]).optional(),
  snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  issuedAt: z.iso.datetime(),
}).strict().refine(value => value.paper.content.business.logoPath === null ||
  value.paper.content.business.logoPath === `/api/invoices/${value.invoiceId}/logo`);

export const invoiceIssuanceResultSchema = z.object({
  invoiceId: z.uuid(), number: z.string().trim().min(1).max(80),
  snapshotHash: z.string().regex(/^[0-9a-f]{64}$/), issuedAt: z.iso.datetime(),
}).strict();

const publicInvoiceLogoPathSchema = z.string().regex(
  /^\/api\/public\/invoices\/[A-Za-z0-9_-]{43}\/logo$/,
).nullable();
const publicInvoiceBusinessSchema = invoiceIssuanceContentSchema.shape.business
  .omit({ requireServiceAddress: true })
  .extend({
    logoPath: publicInvoiceLogoPathSchema,
  }).strict();
const publicInvoiceContentSchema = invoiceIssuanceContentSchema.omit({ business: true }).extend({
  business: publicInvoiceBusinessSchema,
}).strict();
export const publicInvoiceReadSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("ready"),
    paymentStatus: z.enum(["unpaid", "overdue", "paid", "no-payment-required"]),
    squarePaymentUrl: squarePaymentUrl.optional(),
    squarePaymentPending: z.literal(true).optional(),
    invoiceId: z.uuid(),
    snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
    customerResponse: invoiceCustomerResponseSchema,
    paper: z.object({
      number: z.string().min(1).max(80),
      content: publicInvoiceContentSchema,
      amounts: invoiceIssuanceAmountsSchema,
    }).strict(),
  }).strict(),
  z.object({ state: z.enum(["error", "unavailable"]) }).strict(),
]).refine(value => value.state !== "ready" ||
  (value.paper.amounts.totalCents === 0
    ? value.paymentStatus === "no-payment-required"
    : value.paymentStatus !== "no-payment-required") &&
  (value.state !== "ready" || value.customerResponse.status !== "declined" ||
    (value.paper.content.paymentLink === undefined && value.squarePaymentUrl === undefined && !value.squarePaymentPending)) &&
  (value.state !== "ready" || (!value.squarePaymentUrl && !value.squarePaymentPending) ||
    value.paymentStatus === "unpaid" || value.paymentStatus === "overdue"));
export type PublicInvoiceRead = z.infer<typeof publicInvoiceReadSchema>;

export const invoicePublicTokenSchema = publicLinkTokenSchema;
export const invoicePublicLinkPathSchema = z.string().regex(/^\/i\/[A-Za-z0-9_-]{43}$/);
export const invoicePublicLinkResultSchema = z.object({
  path: invoicePublicLinkPathSchema,
}).strict();

export const invoiceDeliveryStateSchema = z.enum(["not-sent", "queued", "sent", "failed"]);
export type InvoiceDeliveryState = z.infer<typeof invoiceDeliveryStateSchema>;

export const invoiceDeliveryReadSchema = z.object({
  state: z.literal("ready"),
  invoiceId: z.uuid(),
  canSend: z.boolean(),
  canCreateLink: z.boolean(),
  deliveryAvailable: z.boolean(),
  publicLinkPath: invoicePublicLinkPathSchema.nullable(),
  customerResponse: invoiceCustomerResponseSchema.nullable(),
  recipientEmail: z.email().nullable(),
  delivery: z.object({
    state: invoiceDeliveryStateSchema,
    recipientEmail: z.email().nullable(),
    updatedAt: z.iso.datetime().nullable(),
    nextAttemptAt: z.iso.datetime().nullable(),
    failureMessage: z.string().max(500).nullable(),
  }).strict(),
}).strict();
export type InvoiceDeliveryRead = z.infer<typeof invoiceDeliveryReadSchema>;

export const invoiceDeliveryRequestSchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
  expectedSnapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  recipientEmail: z.string().trim().email().max(254),
  submissionId: z.uuid(),
}).strict();
export type InvoiceDeliveryRequest = z.infer<typeof invoiceDeliveryRequestSchema>;

export const invoiceDeliveryQueueResultSchema = z.object({
  state: z.enum(["queued", "sent", "failed"]),
  deliveryId: z.uuid(),
}).strict();

export const invoiceEmailInputSchema = z.object({
  baseURL: z.string().url(),
  token: invoicePublicTokenSchema,
  to: z.string().trim().email().max(254),
  subject: z.string().trim().min(1).max(240).refine(value => !/[\r\n]/.test(value)),
  businessName: z.string().trim().min(1).max(160),
  recipientName: z.string().trim().max(160),
  number: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(200),
  totalCents: z.number().int().min(0).max(100_000_000_000),
  dueDate: z.iso.date(),
}).strict();
export type InvoiceEmailInput = z.infer<typeof invoiceEmailInputSchema>;

export const issueInvoiceSchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
  expectedVersion: z.number().int().positive(),
  submissionId: z.uuid(),
  reviewHash: z.string().regex(/^[0-9a-f]{64}$/),
  squareCheckout: z.uuid().optional(),
  coverageConfirmationId: z.uuid().optional(),
  paymentLink: estimatePaymentLinkSchema.optional(),
}).strict().refine(value => !(value.squareCheckout && value.paymentLink !== undefined));
export type IssueInvoiceInput = z.infer<typeof issueInvoiceSchema>;
export const invoiceIssuanceResolutionSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("issued"), result: invoiceIssuanceResultSchema }).strict(),
  z.object({ state: z.literal("cancelled") }).strict(),
]);
export const pendingInvoiceIssuanceSchema = z.object({
  userId: z.string().min(1).max(200),
  input: issueInvoiceSchema,
}).strict();
export type PendingInvoiceIssuance = z.infer<typeof pendingInvoiceIssuanceSchema>;
