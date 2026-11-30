import { z } from "zod";
import { jobDateSchema } from "../job";

const date = jobDateSchema.refine(value => !value.startsWith("0000"));
const count = z.number().int().nonnegative().refine(Number.isSafeInteger);
const text = z.string().trim().min(1).max(4000).refine(value => !/[\u0000-\u001f\u007f]/.test(value));
const period = z.object({ from: date, to: date }).strict().refine(value =>
  value.from <= value.to &&
  (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / 86_400_000 < 366);
const views = z.enum(["invoiced", "outstanding", "overdue", "paid"]);
const kinds = z.enum(["issued", "voided", "outstanding", "overdue", "paid"]);
export const invoiceReportQuerySchema = z.object({
  workspaceId: z.uuid(), view: views, period, selected: kinds,
  page: z.number().int().min(1).max(100000),
  pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]),
}).strict().refine(value => value.view === "invoiced"
  ? value.selected === "issued" || value.selected === "voided" : value.selected === value.view);
export type InvoiceReportQuery = z.infer<typeof invoiceReportQuerySchema>;

const money = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("available"), cents: count }).strict(),
  z.object({ kind: z.literal("unavailable"), explanation: text }).strict(),
]);
const metric = z.object({ count, money }).strict();
const commonRow = {
  id: z.uuid(), invoiceId: z.uuid(), invoiceNumber: text, label: text, customerName: text,
  issueDate: date, totalCents: count.max(100_000_000_000).nullable(),
};
const row = z.discriminatedUnion("kind", [
  z.object({ ...commonRow, kind: z.literal("issued"), dueDate: date,
    status: z.enum(["unpaid", "overdue", "paid", "noPaymentRequired"]) }).strict(),
  z.object({ ...commonRow, kind: z.literal("voided"), voidedDate: date }).strict(),
  z.object({ ...commonRow, kind: z.literal("outstanding"), dueDate: date,
    status: z.enum(["unpaid", "overdue"]) }).strict(),
  z.object({ ...commonRow, kind: z.literal("overdue"), dueDate: date }).strict(),
  z.object({ ...commonRow, kind: z.literal("paid"), paymentDate: date, recordedBy: text }).strict(),
]);
const common = {
  today: date, timezone: text, snapshotLabel: text, scopeLabel: text,
  evidence: z.object({ kind: kinds, total: count, page: count.refine(value => value > 0),
    pageSize: z.union([z.literal(25), z.literal(50), z.literal(100)]), rows: z.array(row).max(100) }).strict(),
};
const report = z.discriminatedUnion("view", [
  z.object({ ...common, view: z.literal("invoiced"), from: date, to: date, periodLabel: text,
    issued: metric, voided: metric }).strict(),
  z.object({ ...common, view: z.literal("outstanding"), outstanding: metric }).strict(),
  z.object({ ...common, view: z.literal("overdue"), overdue: metric }).strict(),
  z.object({ ...common, view: z.literal("paid"), from: date, to: date, periodLabel: text, paid: metric }).strict(),
]);
export const invoiceReportReadResultSchema = z.object({
  workspaceId: z.uuid(), viewerId: text, policyRevision: count, asOf: z.iso.datetime(),
  query: invoiceReportQuerySchema, canReadMoney: z.boolean(), canExport: z.boolean(), report,
}).strict().superRefine((value, ctx) => {
  const { query, report: result, canReadMoney } = value;
  const metricValue = result.view === "invoiced"
    ? result[result.evidence.kind === "voided" ? "voided" : "issued"]
    : result.view === "outstanding" ? result.outstanding
      : result.view === "overdue" ? result.overdue : result.paid;
  const metrics = result.view === "invoiced" ? [result.issued, result.voided] : [metricValue];
  const evidence = result.evidence;
  const amounts = evidence.rows.reduce((sum, item) => sum + (item.totalCents ?? 0), 0);
  const validRow = (item: z.infer<typeof row>) => {
    if (item.kind === "issued") return result.view === "invoiced" &&
      item.issueDate >= result.from && item.issueDate <= result.to &&
      (item.status !== "overdue" || item.dueDate < result.today) &&
      (item.status !== "unpaid" || item.dueDate >= result.today) &&
      (item.totalCents === null || (item.totalCents === 0) === (item.status === "noPaymentRequired"));
    if (item.kind === "voided") return result.view === "invoiced" &&
      item.issueDate >= result.from && item.issueDate <= result.to && item.voidedDate <= result.today;
    if (item.kind === "outstanding") return result.view === "outstanding" && item.totalCents !== 0 &&
      (item.status === "overdue" ? item.dueDate < result.today : item.dueDate >= result.today);
    if (item.kind === "overdue") return result.view === "overdue" &&
      item.totalCents !== 0 && item.dueDate < result.today;
    return result.view === "paid" && item.totalCents !== 0 &&
      item.paymentDate >= result.from && item.paymentDate <= result.to;
  };
  const valid = value.workspaceId === query.workspaceId && result.view === query.view &&
    validClock({ asOf: value.asOf, today: result.today, timezone: result.timezone }) &&
    result.today >= query.period.to && evidence.kind === query.selected &&
    evidence.pageSize === query.pageSize &&
    evidence.page === Math.min(query.page, Math.max(1, Math.ceil(evidence.total / evidence.pageSize))) &&
    evidence.total === metricValue.count &&
    evidence.rows.length === Math.min(evidence.pageSize, Math.max(0, evidence.total - (evidence.page - 1) * evidence.pageSize)) &&
    new Set(evidence.rows.map(item => item.id)).size === evidence.rows.length &&
    metrics.every(item => (item.money.kind === "available") === canReadMoney) &&
    evidence.rows.every(item => item.kind === evidence.kind && item.invoiceId === item.id && validRow(item) &&
      (item.totalCents !== null) === canReadMoney && item.issueDate <= result.today) &&
    (metricValue.money.kind !== "available" ||
      Number.isSafeInteger(amounts) && amounts <= metricValue.money.cents &&
      (evidence.total !== evidence.rows.length || amounts === metricValue.money.cents)) &&
    (!("from" in result) || result.from === query.period.from && result.to === query.period.to);
  if (!valid) ctx.addIssue({ code: "custom", message: "Invoice report evidence and authority do not reconcile." });
});
export type InvoiceReportReadResult = z.infer<typeof invoiceReportReadResultSchema>;

export const invoiceReportExportInputSchema = z.object({
  query: invoiceReportQuerySchema, dataset: z.enum(["summary", "evidence"]),
}).strict();
export type InvoiceReportExportInput = z.infer<typeof invoiceReportExportInputSchema>;
export function invoiceReportExportColumns(input: InvoiceReportExportInput, canReadMoney: boolean) {
  const common = ["report_view", "dataset", "date_basis", "period_from", "period_to", "snapshot_at_utc", "workspace_timezone"];
  const columns = input.dataset === "summary"
    ? ["issued_count", "voided_count", "selected_count", ...(canReadMoney ? ["issued_cents", "voided_cents", "selected_cents"] : [])]
    : ["invoice_id", "invoice_number", "invoice_name", "customer_name", "issue_date", "evidence_kind",
      "status", "due_date", "voided_date", "payment_date", "recorded_by", ...(canReadMoney ? ["total_cents"] : [])];
  return [...common, ...columns];
}
const limits = z.object({
  rows: count.refine(value => value > 0), bytes: count.refine(value => value > 0),
  durationMs: count.refine(value => value > 0),
}).strict();
const exportMetadata = {
  workspaceId: z.uuid(), policyRevision: count, asOf: z.iso.datetime(), today: date, timezone: text,
  canReadMoney: z.boolean(), count, limits,
};
function validClock(value: { asOf: string; today: string; timezone: string }) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: value.timezone, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(value.asOf));
    return ["year", "month", "day"].map(type => parts.find(part => part.type === type)?.value).join("-") === value.today;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return false;
  }
}
export const invoiceReportExportPreviewSchema = z.object({
  ...exportMetadata, input: invoiceReportExportInputSchema, viewerId: text, columns: z.array(text).min(1),
}).strict().refine(value => validClock(value) && value.workspaceId === value.input.query.workspaceId &&
  value.input.query.period.to <= value.today &&
  (value.input.dataset !== "summary" || value.count === 1) &&
  JSON.stringify(value.columns) === JSON.stringify(invoiceReportExportColumns(value.input, value.canReadMoney)));
export type InvoiceReportExportPreview = z.infer<typeof invoiceReportExportPreviewSchema>;
export const invoiceReportExportGenerationSchema = z.object({ ...exportMetadata, id: z.uuid() }).strict()
  .refine(value => validClock(value) && value.count <= value.limits.rows);
