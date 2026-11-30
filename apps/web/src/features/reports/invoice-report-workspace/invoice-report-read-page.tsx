"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { invoiceReportQuerySchema, invoiceReportReadResultSchema, type InvoiceReportReadResult } from "@salesmora/contracts";
import { FormFeedback, SeafoamOutlineButton } from "@salesmora/ui";
import { ApiQueryScopeBoundary } from "../../api/api-query-provider";
import { resolveReportPeriod, type ReportPeriodSelection } from "../report-date-controls/report-date-controls.validation";
import { useReportRead } from "../use-report-read";
import { ReportAssistantContext } from "../report-page-layout/report-assistant-context";
import { InvoiceReportPage } from "./invoice-report-page";
import { InvoiceReportExport } from "./invoice-report-export";
import { invoiceReportViews, validInvoiceReportResult, type InvoiceEvidenceKind, type InvoiceReportView } from "./invoice-report-workspace.validation";

export function InvoiceReportReadPage({ initial, onRecord, onReload }: {
  initial: InvoiceReportReadResult; onRecord: (id: string) => void; onReload: () => void;
}) {
  return <ApiQueryScopeBoundary scope={{ viewerId: initial.viewerId, workspaceId: initial.workspaceId }}>
    <InvoiceReportReadHost initial={initial} onRecord={onRecord} onReload={onReload} />
  </ApiQueryScopeBoundary>;
}

function InvoiceReportReadHost({ initial, onRecord, onReload }: {
  initial: InvoiceReportReadResult; onRecord: (id: string) => void; onReload: () => void;
}) {
  const [view, setView] = useState<InvoiceReportView>(initial.query.view);
  const [period, setPeriod] = useState<ReportPeriodSelection>({ preset: "custom", ...initial.query.period });
  const [selected, setSelected] = useState<InvoiceEvidenceKind>(initial.query.selected);
  const [page, setPage] = useState(initial.query.page), [pageSize, setPageSize] = useState<number>(initial.query.pageSize);
  const [exportOpen, setExportOpen] = useState(false);
  const range = useMemo(() => {
    const result = resolveReportPeriod(period, initial.report.today, "history").range;
    if (!result) throw new Error("Choose a valid invoice report period.");
    return { from: result.from, to: result.to };
  }, [period, initial.report.today]);
  const query = useMemo(() => invoiceReportQuerySchema.parse({
    workspaceId: initial.workspaceId, view, selected, period: range, page, pageSize,
  }), [initial.workspaceId, view, selected, range, page, pageSize]);
  const key = `${initial.workspaceId}:${initial.viewerId}:${initial.policyRevision}:${JSON.stringify(query)}`;
  const validate = useCallback((raw: unknown) => {
    const result = invoiceReportReadResultSchema.parse(raw);
    if (JSON.stringify(result.query) !== JSON.stringify(query) || result.workspaceId !== initial.workspaceId ||
      result.viewerId !== initial.viewerId || result.policyRevision !== initial.policyRevision ||
      result.canReadMoney !== initial.canReadMoney || result.canExport !== initial.canExport ||
      result.report.today !== initial.report.today || result.report.timezone !== initial.report.timezone ||
      result.report.scopeLabel !== initial.report.scopeLabel ||
      !validInvoiceReportResult(result.report, view, period, result.canReadMoney, initial.report.today, initial.report.timezone)) {
      throw new Error("Invoice report or access changed. Reload the report.");
    }
  }, [initial, period, query, view]);
  const loaded = useReportRead({ key, initial, initialUpdatedAt: Date.parse(initial.asOf), validate,
    url: `/api/reports/invoices?${new URLSearchParams({ query: JSON.stringify(query) })}`,
    failureMessage: "Invoice report could not be loaded. Try again." });
  let result: InvoiceReportReadResult | undefined;
  let error = loaded.error;
  if (!loaded.pending && loaded.raw) {
    try { validate(loaded.raw); result = invoiceReportReadResultSchema.parse(loaded.raw); }
    catch (failure) { error = failure instanceof Error ? failure.message : "Invoice report data is invalid."; }
  }
  const pending = loaded.pending;
  return <>
    <ReportAssistantContext area="invoices" workspaceId={initial.workspaceId} query={query}
      period={period} ready={!pending && !error && !!result && !loaded.denied} />
    {error && <div className="grid justify-items-start gap-3 p-4">
      <FormFeedback kind="error" message={error} />
      <SeafoamOutlineButton label="Reload report access" onClick={onReload} />
    </div>}
    <InvoiceReportPage
      state={pending ? { kind: "loading" } : result && !error ? { kind: "ready", result: result.report } : { kind: "error" }}
      view={view} availableViews={invoiceReportViews} period={period} today={initial.report.today}
      timezone={initial.report.timezone} scopeLabel={initial.report.scopeLabel}
      canRead={!loaded.denied} canReadMoney={result?.canReadMoney ?? initial.canReadMoney}
      canExport={!pending && !error && !!result?.canExport} pending={pending}
      onViewChange={next => { setView(next); setSelected(next === "invoiced" ? "issued" : next); setPage(1); }}
      onPeriodApply={next => { setPeriod(next); setPage(1); }}
      onEvidence={next => { if (!pending && result && (view === "invoiced" && (next === "issued" || next === "voided") || next === view)) {
        setSelected(next); setPage(1);
      } }}
      onRecord={id => { if (!pending && result?.report.evidence.rows.some(row => row.invoiceId === id)) onRecord(id); }}
      onExport={() => { if (!pending && result?.canExport) setExportOpen(true); }}
      onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} onRetry={loaded.refresh}
    />
    {exportOpen && result && !pending && !error && <InvoiceReportExport report={result}
      onClose={() => setExportOpen(false)} onReload={() => { setExportOpen(false); onReload(); }} />}
  </>;
}

export function InvoiceReportRoute({ initial }: { initial: InvoiceReportReadResult }) {
  const router = useRouter();
  return <InvoiceReportReadPage initial={initial} onReload={() => router.refresh()}
    onRecord={id => router.push(`/invoices/${encodeURIComponent(id)}/review?workspace=${encodeURIComponent(initial.workspaceId)}`)} />;
}
