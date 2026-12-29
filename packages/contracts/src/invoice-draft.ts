import { z } from "zod";
import { estimateDraftValuesSchema, estimateParentTypeSchema } from "./estimate";
import { estimateEditorSeedSchema } from "./estimate-read";
import { estimateIntakeCustomerSchema, estimateIntakeQuerySchema, estimateIntakeRecordsSchema } from "./estimate-related";
import { invoiceCustomerResponseStatusSchema } from "./invoice-customer-response";
import { invoiceChangeOrderConversionViewSchema } from "./invoice-change-order";

const estimateTerms = estimateDraftValuesSchema.shape.terms;

export const invoiceDraftValuesSchema = estimateDraftValuesSchema
  .omit({ terms: true })
  .extend({
    terms: estimateTerms.omit({ validUntil: true, deposit: true }).extend({
      issueDate: z.union([z.literal(""), z.iso.date()]),
      dueDate: z.union([z.literal(""), z.iso.date()]),
    }).strict(),
  }).strict();
export type InvoiceDraftValues = z.infer<typeof invoiceDraftValuesSchema>;

export const invoiceIntakeQuerySchema = estimateIntakeQuerySchema;
export const invoiceIntakeRecordsSchema = estimateIntakeRecordsSchema;
export const invoiceCreationContextSchema = z.object({
  workspaceId: z.uuid(),
  customerId: z.uuid(),
  parentType: estimateParentTypeSchema,
  parentId: z.uuid(),
}).strict().refine(input => input.parentType !== "customer" || input.parentId === input.customerId, {
  path: ["parentId"], message: "Customer parent must match the selected customer.",
});
export const invoiceCreationSeedSchema = z.object({
  workspaceId: z.uuid(),
  customerId: z.uuid(),
  parent: estimateEditorSeedSchema.shape.parent.unwrap(),
  members: estimateEditorSeedSchema.shape.members,
}).strict().refine(seed => seed.parent.customer?.id === seed.customerId &&
  (seed.parent.type !== "customer" || seed.parent.id === seed.customerId), {
  path: ["parent", "customer"], message: "Parent must match the selected customer.",
});

export const createInvoiceDraftSchema = z.object({
  workspaceId: z.uuid(),
  submissionId: z.uuid(),
  customerId: z.uuid(),
  parentType: estimateParentTypeSchema,
  parentId: z.uuid(),
  values: invoiceDraftValuesSchema,
}).strict().superRefine((input, context) => {
  if (input.parentType === "customer" && input.parentId !== input.customerId) {
    context.addIssue({ code: "custom", path: ["parentId"], message: "Customer parent must match the selected customer." });
  }
});
export type CreateInvoiceDraftInput = z.infer<typeof createInvoiceDraftSchema>;

export const updateInvoiceDraftSchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
  expectedVersion: z.number().int().positive(),
  values: invoiceDraftValuesSchema,
}).strict();
export type UpdateInvoiceDraftInput = z.infer<typeof updateInvoiceDraftSchema>;

export const deleteInvoiceDraftSchema = updateInvoiceDraftSchema.omit({ values: true });
export const invoiceDraftDeleteResultSchema = z.object({ id: z.uuid(), deleted: z.literal(true) }).strict();

export const invoiceDraftSaveResultSchema = z.object({
  id: z.uuid(),
  version: z.number().int().positive(),
  updatedAt: z.iso.datetime(),
}).strict();
export const invoiceDraftReadResultSchema = invoiceDraftSaveResultSchema.extend({
  customerId: z.uuid(),
  parentType: estimateParentTypeSchema,
  parentId: z.uuid(),
  values: invoiceDraftValuesSchema,
  canEdit: z.boolean(),
  canDelete: z.boolean().optional(),
  contextState: z.enum(["ready", "denied", "changed"]),
}).strict().refine(value =>
  (value.parentType !== "customer" || value.parentId === value.customerId) &&
  (!(value.canEdit || value.canDelete) || value.contextState === "ready"));

export const invoiceDraftEditorContextSchema = z.object({
  workspaceId: z.uuid(),
  invoiceId: z.uuid(),
  parent: estimateEditorSeedSchema.shape.parent,
  members: estimateEditorSeedSchema.shape.members,
}).strict();

export const invoiceDraftListQuerySchema = z.object({
  workspaceId: z.uuid(),
  search: z.string().max(200),
  parent: z.enum(["all", "customer", "job", "lead"]),
  page: z.number().int().min(1).max(100000),
  pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]),
}).strict();
export const invoiceDraftListResultSchema = z.object({
  query: invoiceDraftListQuerySchema,
  rows: z.array(z.object({
    id: z.uuid(), name: z.string().min(1).max(120), customerName: z.string().nullable(),
    parent: z.object({ type: estimateParentTypeSchema, label: z.string() }).strict().nullable(),
    totalCents: z.number().int().nonnegative().nullable(), updatedAt: z.iso.datetime(),
  }).strict()).max(100),
  total: z.number().int().nonnegative(),
}).strict().refine(value => value.rows.length <= value.query.pageSize && value.rows.length <= value.total, {
  path: ["rows"], message: "Invalid invoice Draft page.",
});

export const invoiceListQuerySchema = invoiceDraftListQuerySchema.extend({
  view: z.enum(["all", "drafts", "sent", "unpaid", "paid"]),
}).strict();
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;
const invoiceListBaseRowSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(120),
  customerName: z.string().nullable(),
  parent: z.object({ type: estimateParentTypeSchema, label: z.string() }).strict().nullable(),
});
const invoiceListDraftRowSchema = invoiceListBaseRowSchema.extend({
  status: z.literal("draft"),
  number: z.null(),
  delivery: z.literal("notSent"),
  customerResponse: z.null(),
  dueDate: z.union([z.null(), z.iso.date()]),
  totalCents: z.number().int().nonnegative().nullable(),
}).strict();
const invoiceListIssuedRowSchema = invoiceListBaseRowSchema.extend({
  status: z.enum(["unpaid", "overdue", "paid", "noPaymentRequired", "void"]),
  number: z.string().min(1).max(120),
  delivery: z.enum(["notSent", "queued", "sent", "failed"]),
  customerResponse: invoiceCustomerResponseStatusSchema,
  dueDate: z.iso.date(),
  totalCents: z.number().int().nonnegative(),
}).strict().superRefine((row, context) => {
  if (row.status !== "void" && (row.status === "noPaymentRequired") !== (row.totalCents === 0)) {
    context.addIssue({ code: "custom", path: ["totalCents"], message: "Invoice payment status does not match its total." });
  }
});
export const invoiceListRowSchema = z.discriminatedUnion("status", [
  invoiceListDraftRowSchema,
  invoiceListIssuedRowSchema,
]);
export type InvoiceListRow = z.infer<typeof invoiceListRowSchema>;
export const invoiceListResultSchema = z.object({
  query: invoiceListQuerySchema,
  rows: z.array(invoiceListRowSchema).max(100),
  total: z.number().int().nonnegative(),
}).strict().superRefine((result, context) => {
  if (result.rows.length > result.query.pageSize || result.rows.length > result.total) {
    context.addIssue({ code: "custom", path: ["rows"], message: "Invalid invoice list page." });
  }
  const matchesView = result.rows.every(row => {
    if (result.query.view === "all") return true;
    if (result.query.view === "drafts") return row.status === "draft";
    if (result.query.view === "sent") return row.status !== "draft" && row.delivery === "sent";
    if (result.query.view === "unpaid") return row.status === "unpaid" || row.status === "overdue";
    return row.status === "paid";
  });
  if (!matchesView) context.addIssue({ code: "custom", path: ["rows"], message: "Invoice rows do not match the requested view." });
});
export type InvoiceListResult = z.infer<typeof invoiceListResultSchema>;

export const pendingInvoiceSubmissionSchema = z.object({
  version: z.literal(1),
  userId: z.string().min(1).max(200),
  input: createInvoiceDraftSchema,
}).strict();
export const resolveInvoiceDraftCreationSchema = createInvoiceDraftSchema;
export const invoiceDraftResolutionResultSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("created"), invoiceId: z.uuid() }).strict(),
  z.object({ state: z.literal("cancelled") }).strict(),
]);

export const invoiceConversionCommandSchema = z.object({
  workspaceId: z.uuid(),
  submissionId: z.uuid(),
  estimateId: z.uuid(),
  expectedVersion: z.number().int().positive(),
  snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  customerId: z.uuid(),
  expectedCustomerVersion: z.number().int().positive(),
  parentType: estimateParentTypeSchema,
  parentId: z.uuid(),
  expectedParentVersion: z.number().int().positive(),
}).strict().refine(input => input.parentType !== "customer" || input.parentId === input.customerId, {
  path: ["parentId"], message: "Customer parent must match the reviewed customer.",
});
export type InvoiceConversionCommand = z.infer<typeof invoiceConversionCommandSchema>;
export const pendingInvoiceRecoverySchema = z.union([
  pendingInvoiceSubmissionSchema,
  z.object({ version: z.literal(2), userId: z.string().min(1).max(200), input: invoiceConversionCommandSchema }).strict(),
]);
export type PendingInvoiceRecovery = z.infer<typeof pendingInvoiceRecoverySchema>;

export const invoiceConversionReviewQuerySchema = z.object({
  workspaceId: z.uuid(), estimateId: z.uuid(),
}).strict();
export const invoiceConversionSearchQuerySchema = z.object({
  workspaceId: z.uuid(), q: z.string().trim().max(200).default(""), customerId: z.uuid().optional(),
}).strict();
export const invoiceConversionSearchResultsSchema = z.array(z.object({
  kind: z.literal("estimate"), id: z.uuid(), number: z.string().min(1), name: z.string().min(1),
  status: z.literal("accepted"), revision: z.number().int().positive(), totalCents: z.number().int().nonnegative(),
  customer: estimateIntakeCustomerSchema,
}).strict()).max(50);
export const invoiceConversionReviewSchema = z.object({
  workspaceId: z.uuid(),
  estimateId: z.uuid(),
  number: z.string().min(1),
  revision: z.number().int().positive(),
  name: z.string().min(1),
  totalCents: z.number().int().nonnegative(),
  expectedVersion: z.number().int().positive(),
  snapshotHash: z.string().regex(/^[0-9a-f]{64}$/),
  customer: z.object({ id: z.uuid(), name: z.string().min(1) }).strict(),
  expectedCustomerVersion: z.number().int().positive(),
  parentType: estimateParentTypeSchema,
  parentId: z.uuid(),
  expectedParentVersion: z.number().int().positive(),
  customerAssociationUnverified: z.boolean(),
  changeOrders: invoiceChangeOrderConversionViewSchema.optional(),
  existingInvoice: z.discriminatedUnion("state", [
    z.object({ state: z.literal("draft"), invoiceId: z.uuid() }).strict(),
    z.object({ state: z.literal("issued"), invoiceId: z.uuid() }).strict(),
    z.object({ state: z.literal("unavailable") }).strict(),
  ]).optional(),
}).strict().refine(value => value.parentType !== "customer" || value.parentId === value.customer.id, {
  path: ["parentId"], message: "Customer parent must match the reviewed customer.",
});

export const invoiceConversionResultSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("created"), invoiceId: z.uuid() }).strict(),
  z.object({ state: z.literal("duplicate") }).strict(),
  z.object({ state: z.literal("cancelled") }).strict(),
]);
