import type { Knex } from "knex";
import {
  invoiceReportExportColumns, invoiceReportExportGenerationSchema, invoiceReportExportInputSchema,
  invoiceReportExportPreviewSchema, type AuthorizationContext, type InvoiceReportExportInput,
  type PermissionId,
} from "@salesmora/contracts";
import { AuthorizationAccessError, type WorkspaceIdentity } from "../authorization/store";
import { reportExportLimits, withReportExportSnapshot } from "./lead-export";
import { createReportCSVStream } from "./report-export-stream";
import { invoiceEvidenceMatches, invoiceReportEvidence, readInvoiceReportWithAuthorityInTransaction } from "./invoice-read";

function validate(identity: WorkspaceIdentity, raw: InvoiceReportExportInput) {
  const input = invoiceReportExportInputSchema.parse(raw);
  if (input.query.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return input;
}

async function prepare(trx: Knex.Transaction, context: AuthorizationContext, input: InvoiceReportExportInput) {
  const result = await readInvoiceReportWithAuthorityInTransaction(trx, context, input.query);
  if (!result.canExport) throw new AuthorizationAccessError();
  const { report, query, canReadMoney } = result;
  const dateBasis = query.view === "invoiced" ? "issued-date"
    : query.view === "paid" ? "payment-date" : "current-snapshot";
  const common = [query.view, input.dataset, dateBasis,
    query.view === "invoiced" || query.view === "paid" ? query.period.from : null,
    query.view === "invoiced" || query.view === "paid" ? query.period.to : null,
    result.asOf, report.timezone];
  const columns = invoiceReportExportColumns(input, canReadMoney);
  const metricValue = report.view === "invoiced"
    ? report[query.selected === "voided" ? "voided" : "issued"]
    : report.view === "outstanding" ? report.outstanding : report.view === "overdue" ? report.overdue : report.paid;
  async function* rows(signal?: AbortSignal): AsyncGenerator<readonly (string | number | null)[]> {
    signal?.throwIfAborted();
    if (input.dataset === "summary") {
      const issued = report.view === "invoiced" ? report.issued : null;
      const voided = report.view === "invoiced" ? report.voided : null;
      const amount = (metric: typeof metricValue | null) => metric?.money.kind === "available" ? metric.money.cents : null;
      yield [...common, issued?.count ?? null, voided?.count ?? null, metricValue.count,
        ...(canReadMoney ? [amount(issued), amount(voided), amount(metricValue)] : [])];
      return;
    }
    for await (const row of invoiceReportEvidence(trx, context, report.today, report.timezone, canReadMoney, signal)) {
      if (!invoiceEvidenceMatches(row, query) || row.kind !== query.selected) continue;
      yield [...common, row.invoiceId, row.invoiceNumber, row.label, row.customerName, row.issueDate, row.kind,
        "status" in row ? row.status : null, "dueDate" in row ? row.dueDate : null,
        row.kind === "voided" ? row.voidedDate : null, row.kind === "paid" ? row.paymentDate : null,
        row.kind === "paid" ? row.recordedBy : null, ...(canReadMoney ? [row.totalCents] : [])];
    }
  }
  return { result, columns, rows, count: input.dataset === "summary" ? 1 : metricValue.count };
}

type Projection = Awaited<ReturnType<typeof prepare>>;
function preview(input: InvoiceReportExportInput, projection: Projection, limits: ReturnType<typeof reportExportLimits>) {
  const { result, columns, count } = projection;
  return invoiceReportExportPreviewSchema.parse({ input, workspaceId: result.workspaceId, viewerId: result.viewerId,
    policyRevision: result.policyRevision, asOf: result.asOf, today: result.report.today,
    timezone: result.report.timezone, canReadMoney: result.canReadMoney, count, columns, limits });
}

export async function previewInvoiceReportExport(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: InvoiceReportExportInput,
) {
  const input = validate(identity, raw), limits = reportExportLimits();
  return withReportExportSnapshot(db, identity, enabled, AbortSignal.timeout(limits.durationMs),
    async (trx, context) => preview(input, await prepare(trx, context, input), limits));
}

export async function createInvoiceReportCSVExport(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: InvoiceReportExportInput,
  signal?: AbortSignal,
) {
  const input = validate(identity, raw);
  return createReportCSVStream(db, identity, enabled, {
    report: "invoices", label: "Invoices", dataset: input.dataset,
    selection: JSON.stringify({ view: input.query.view, selected: input.query.selected, period: input.query.period }),
    prepare: async (trx, context, limits) => {
      const projection = await prepare(trx, context, input);
      return { preview: preview(input, projection, limits), rows: projection.rows };
    },
    auditScopes: value => ({ scope: "workspace", outputScopes: JSON.stringify({ money: value.canReadMoney }) }),
    generation: (value, id) => invoiceReportExportGenerationSchema.parse({
      id, workspaceId: value.workspaceId, policyRevision: value.policyRevision, asOf: value.asOf, today: value.today,
      timezone: value.timezone, canReadMoney: value.canReadMoney, count: value.count, limits: value.limits,
    }),
  }, signal);
}
