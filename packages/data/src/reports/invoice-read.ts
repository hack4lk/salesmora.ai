import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  invoiceReportQuerySchema, invoiceReportReadResultSchema,
  type AuthorizationContext, type InvoiceReportQuery, type InvoiceReportReadResult,
} from "@salesmora/contracts";
import { addCalendarDays, authorize, resolveInvoiceReportScope } from "@salesmora/domain";
import { AuthorizationAccessError } from "../authorization/store";
import { verifyInvoiceIssuedSnapshot } from "../invoices/issuance";

type Report = InvoiceReportReadResult["report"];
type EvidenceRow = Report["evidence"]["rows"][number];
type Kind = EvidenceRow["kind"];
type SourceRow = {
  invoiceId: string; number: number; snapshot: unknown; snapshotHash: string;
  issueDate: string; voidedDate: string | null; paymentId: string | null;
  paymentCount: string; paymentAmount: string | null; paymentDate: string | null;
  actorName: string | null; activeMemberId: string | null;
};
export const invoiceReportScopeLabel = "All invoices in the authorized workspace";
const unavailableMoney = "Financial report amount access is unavailable.";

export async function invoiceReportContext(trx: Knex.Transaction, context: AuthorizationContext) {
  if (!resolveInvoiceReportScope(context).allowed) throw new AuthorizationAccessError();
  const clock = await trx("workspaces").where({ id: context.workspaceId }).select("timezone",
    trx.raw('statement_timestamp() AS "asOf"'),
    trx.raw(`to_char(statement_timestamp() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today`)).first();
  if (typeof clock?.timezone !== "string" || !(clock.asOf instanceof Date) || typeof clock.today !== "string") {
    throw new Error("The workspace clock is unavailable for the invoice report.");
  }
  return {
    clock: { timezone: clock.timezone as string, asOf: clock.asOf as Date, today: clock.today as string },
    canReadMoney: authorize(context, { permission: "reports.financial.read" }).allowed,
    canExport: authorize(context, { permission: "reports.export" }).allowed,
  };
}

/** Reads a single statement snapshot; callers must exhaust or close this cursor. */
export async function* invoiceReportEvidence(
  trx: Knex.Transaction, context: AuthorizationContext, today: string, timezone: string,
  canReadMoney: boolean, signal?: AbortSignal, checkActive?: () => void,
): AsyncGenerator<EvidenceRow> {
  const cursor = `invoice_report_${randomUUID().replaceAll("-", "")}`;
  await trx.raw(`DECLARE ?? NO SCROLL CURSOR FOR
    SELECT issued."invoiceId", issued.number, issued.snapshot, issued."snapshotHash",
      to_char(issued."issuedAt" AT TIME ZONE ?, 'YYYY-MM-DD') AS "issueDate",
      to_char(voided."createdAt" AT TIME ZONE ?, 'YYYY-MM-DD') AS "voidedDate",
      active.id AS "paymentId", active."paymentCount", active."paymentAmount",
      to_char(active."paymentDate", 'YYYY-MM-DD') AS "paymentDate",
      actor.name AS "actorName", member."userId" AS "activeMemberId"
    FROM "invoiceIssuances" issued
    LEFT JOIN "invoiceVoids" voided ON voided."workspaceId" = issued."workspaceId"
      AND voided."invoiceId" = issued."invoiceId"
    LEFT JOIN LATERAL (
      SELECT p.id, p."actorId", p."paymentDate", p."amountCents"::text AS "paymentAmount",
        count(*) OVER ()::text AS "paymentCount"
      FROM "invoicePaymentEvents" p
      WHERE p."workspaceId" = issued."workspaceId" AND p."invoiceId" = issued."invoiceId"
        AND p.action = 'recorded' AND NOT EXISTS (
          SELECT 1 FROM "invoicePaymentEvents" r WHERE r."workspaceId" = p."workspaceId"
            AND r."invoiceId" = p."invoiceId" AND r.action = 'reversed' AND r."reversesEventId" = p.id)
      ORDER BY p.id LIMIT 1
    ) active ON TRUE
    LEFT JOIN users actor ON actor.id = active."actorId"
    LEFT JOIN "workspaceMemberships" member ON member."workspaceId" = issued."workspaceId"
      AND member."userId" = active."actorId"
    WHERE issued."workspaceId" = ?
    ORDER BY issued."issuedAt" DESC, issued."invoiceId" DESC`, [cursor, timezone, timezone, context.workspaceId]);
  try {
    while (true) {
      signal?.throwIfAborted();
      checkActive?.();
      const batch = await trx.raw<{ rows: SourceRow[] }>("FETCH FORWARD 100 FROM ??", [cursor]);
      if (!batch.rows.length) break;
      for (const source of batch.rows) {
        signal?.throwIfAborted();
        checkActive?.();
        const snapshot = verifyInvoiceIssuedSnapshot(source.snapshot, source.number, source.snapshotHash);
        const total = snapshot.amounts.totalCents;
        if (source.issueDate > today || source.voidedDate && source.voidedDate > today ||
          source.paymentId && (source.paymentCount !== "1" || Number(source.paymentAmount) !== total ||
            total === 0 || !source.paymentDate || source.voidedDate)) {
          throw new Error("Invoice report payment or void evidence is inconsistent.");
        }
        const base = { id: source.invoiceId, invoiceId: source.invoiceId,
          invoiceNumber: snapshot.content.number, label: snapshot.content.name,
          customerName: snapshot.content.recipientName, issueDate: source.issueDate,
          totalCents: canReadMoney ? total : null };
        if (source.voidedDate) {
          yield { ...base, kind: "voided", voidedDate: source.voidedDate };
        } else {
          const status = total === 0 ? "noPaymentRequired" : source.paymentId ? "paid"
            : snapshot.content.dueDate < today ? "overdue" : "unpaid";
          yield { ...base, kind: "issued", dueDate: snapshot.content.dueDate, status };
          if (status === "unpaid" || status === "overdue") {
            yield { ...base, kind: "outstanding", dueDate: snapshot.content.dueDate, status };
            if (status === "overdue") yield { ...base, kind: "overdue", dueDate: snapshot.content.dueDate };
          } else if (status === "paid" && source.paymentDate) {
            yield { ...base, kind: "paid", paymentDate: source.paymentDate,
              recordedBy: source.activeMemberId ? source.actorName?.trim() || "Former member" : "Former member" };
          }
        }
      }
    }
  } finally { await trx.raw("CLOSE ??", [cursor]); }
}

export function invoiceEvidenceMatches(row: EvidenceRow, query: InvoiceReportQuery) {
  if (query.view === "invoiced") return (row.kind === "issued" || row.kind === "voided") &&
    row.issueDate >= query.period.from && row.issueDate <= query.period.to;
  if (query.view === "paid") return row.kind === "paid" &&
    row.paymentDate >= query.period.from && row.paymentDate <= query.period.to;
  return row.kind === query.view;
}

export async function readInvoiceReportWithAuthorityInTransaction(
  trx: Knex.Transaction, context: AuthorizationContext, raw: InvoiceReportQuery, checkActive?: () => void,
): Promise<InvoiceReportReadResult> {
  const query = invoiceReportQuerySchema.parse(raw);
  if (query.workspaceId !== context.workspaceId) throw new AuthorizationAccessError();
  const { clock, canReadMoney, canExport } = await invoiceReportContext(trx, context);
  if (query.period.to > clock.today) throw new RangeError("Invoice report periods cannot extend beyond the workspace date.");
  const counts: Record<Kind, number> = { issued: 0, voided: 0, outstanding: 0, overdue: 0, paid: 0 };
  const cents: Record<Kind, number> = { issued: 0, voided: 0, outstanding: 0, overdue: 0, paid: 0 };
  const requested: EvidenceRow[] = [];
  let last: EvidenceRow[] = [];
  const offset = (query.page - 1) * query.pageSize;
  for await (const row of invoiceReportEvidence(trx, context, clock.today, clock.timezone, canReadMoney, undefined, checkActive)) {
    if (!invoiceEvidenceMatches(row, query)) continue;
    counts[row.kind]++;
    if (!Number.isSafeInteger(counts[row.kind])) throw new RangeError("Invoice report count exceeds the safe integer range.");
    if (row.totalCents !== null) {
      cents[row.kind] += row.totalCents;
      if (!Number.isSafeInteger(cents[row.kind])) throw new RangeError("Invoice report total exceeds the safe integer range.");
    }
    if (row.kind !== query.selected) continue;
    const index = counts[row.kind] - 1;
    if (index % query.pageSize === 0) last = [];
    last.push(row);
    if (index >= offset && index < offset + query.pageSize) requested.push(row);
  }
  const metric = (kind: Kind) => ({ count: counts[kind], money: canReadMoney
    ? { kind: "available" as const, cents: cents[kind] }
    : { kind: "unavailable" as const, explanation: unavailableMoney } });
  const page = Math.min(query.page, Math.max(1, Math.ceil(counts[query.selected] / query.pageSize)));
  const common = {
    today: clock.today, timezone: clock.timezone,
    snapshotLabel: `As of ${clock.asOf.toISOString()}`, scopeLabel: invoiceReportScopeLabel,
    evidence: { kind: query.selected, total: counts[query.selected], page, pageSize: query.pageSize,
      rows: page === query.page ? requested : last },
  };
  const period = { from: query.period.from, to: query.period.to,
    periodLabel: `${query.period.from} to ${query.period.to}, both dates included` };
  const report: Report = query.view === "invoiced"
    ? { ...common, ...period, view: "invoiced", issued: metric("issued"), voided: metric("voided") }
    : query.view === "outstanding" ? { ...common, view: "outstanding", outstanding: metric("outstanding") }
      : query.view === "overdue" ? { ...common, view: "overdue", overdue: metric("overdue") }
        : { ...common, ...period, view: "paid", paid: metric("paid") };
  return invoiceReportReadResultSchema.parse({ workspaceId: context.workspaceId, viewerId: context.userId,
    policyRevision: context.policy.revision, asOf: clock.asOf.toISOString(), query, canReadMoney, canExport, report });
}

export async function initialInvoiceReportWithAuthorityInTransaction(trx: Knex.Transaction, context: AuthorizationContext) {
  const { clock } = await invoiceReportContext(trx, context);
  return readInvoiceReportWithAuthorityInTransaction(trx, context, {
    workspaceId: context.workspaceId, view: "invoiced", selected: "issued",
    period: { from: addCalendarDays(clock.today, -29), to: clock.today }, page: 1, pageSize: 25,
  });
}
