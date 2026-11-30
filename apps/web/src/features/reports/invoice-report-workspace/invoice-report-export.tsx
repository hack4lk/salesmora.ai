"use client";

import { useEffect, useRef, useState } from "react";
import {
  invoiceReportExportGenerationSchema, invoiceReportExportPreviewSchema,
  type InvoiceReportExportInput, type InvoiceReportExportPreview, type InvoiceReportReadResult,
} from "@salesmora/contracts";
import { fieldClasses, FormFeedback } from "@salesmora/ui";
import { ReportCsvReviewDialog, type ReportCsvReviewState } from "../report-csv-review-dialog/report-csv-review-dialog";
import { receiveReportCSV } from "../receive-report-csv";
import { saveReportCSV } from "../save-report-csv";

export function InvoiceReportExport({ report, onClose, onReload }: {
  report: InvoiceReportReadResult; onClose: () => void; onReload: () => void;
}) {
  const [dataset, setDataset] = useState<InvoiceReportExportInput["dataset"]>("summary");
  const [retry, setRetry] = useState(0), [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [loaded, setLoaded] = useState<{ key: string; state: ReportCsvReviewState; preview?: InvoiceReportExportPreview }>({
    key: "", state: { kind: "loading" },
  });
  const operation = useRef<AbortController | undefined>(undefined), active = useRef(true);
  const key = JSON.stringify([report.query, dataset, retry]);
  const current = loaded.key === key ? loaded : { state: { kind: "loading" as const }, preview: undefined };
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; operation.current?.abort(); };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    operation.current = abort;
    void (async () => {
      try {
        const request = { query: report.query, dataset };
        const response = await fetch("/api/reports/invoices/export/preview", {
          method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request), signal: AbortSignal.any([abort.signal, AbortSignal.timeout(30000)]),
        });
        if (!response.ok) throw new Error("Invoice CSV preview is unavailable. Reload the report and try again.");
        const preview = invoiceReportExportPreviewSchema.parse(await response.json());
        if (JSON.stringify(preview.input) !== JSON.stringify(request) || preview.workspaceId !== report.workspaceId ||
          preview.viewerId !== report.viewerId || preview.policyRevision !== report.policyRevision ||
          preview.canReadMoney !== report.canReadMoney || preview.today !== report.report.today ||
          preview.timezone !== report.report.timezone || Date.parse(preview.asOf) < Date.parse(report.asOf) ||
          dataset === "evidence" && preview.count !== report.report.evidence.total) {
          throw new Error("Invoice report or export access changed. Reload the report before exporting.");
        }
        if (abort.signal.aborted) return;
        const id = crypto.randomUUID();
        setLoaded({ key, preview, state: preview.count > preview.limits.rows ? { kind: "limit" } : { kind: "ready",
          preview: { id, reportLabel: "Invoices", viewLabel: `${request.query.view} / ${dataset}`,
            periodLabel: request.query.view === "invoiced" || request.query.view === "paid"
              ? `${request.query.period.from} - ${request.query.period.to}` : "As of now",
            dateBasisLabel: request.query.view === "invoiced" ? "Issue date" : request.query.view === "paid" ? "Payment date" : "Current snapshot",
            timezone: preview.timezone, filtersLabel: `Evidence: ${request.query.selected}`, scopeLabel: "Workspace",
            filename: `salesmora-${request.query.view}-${dataset}-${preview.today}.csv`, expectedRows: preview.count } } });
      } catch (failure) {
        if (abort.signal.aborted) return;
        setLoaded({ key, state: { kind: "error" } });
        setError(failure instanceof Error ? failure.message : "Invoice CSV preview could not be loaded.");
      }
    })();
    return () => abort.abort();
  }, [report, dataset, key]);
  const download = async (id: string) => {
    if (pending || current.state.kind !== "ready" || current.state.preview.id !== id || !current.preview) {
      throw new Error("Refresh the invoice CSV review.");
    }
    const preview = current.preview;
    const abort = new AbortController(); operation.current = abort;
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(preview.limits.durationMs)]);
    setPending(true); setError(undefined);
    try {
      const response = await fetch("/api/reports/invoices/export", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(preview.input), signal });
      if (!response.ok) throw new Error("Invoice CSV export is unavailable. Reload the report and try again.");
      const blob = await receiveReportCSV(response, preview.columns, invoiceReportExportGenerationSchema, value => {
        if (value.workspaceId !== preview.workspaceId || value.policyRevision !== preview.policyRevision ||
          value.today !== preview.today || value.timezone !== preview.timezone || value.canReadMoney !== preview.canReadMoney ||
          value.count !== preview.count || Date.parse(value.asOf) < Date.parse(preview.asOf) ||
          JSON.stringify(value.limits) !== JSON.stringify(preview.limits)) {
          throw new Error("Invoice export changed. Reload and review it again.");
        }
      }, signal, "Invoice");
      if (!active.current || signal.aborted) throw new Error("CSV download cancelled.");
      saveReportCSV(blob, `salesmora-${preview.input.query.view}-${dataset}-${preview.today}.csv`);
      onClose();
    } catch (failure) {
      if (active.current) {
        setLoaded({ key, state: { kind: "changed" } });
        setError(failure instanceof Error ? failure.message : "Invoice CSV could not be completed.");
      }
      throw failure;
    } finally { if (active.current) setPending(false); }
  };
  return <ReportCsvReviewDialog open canExport={report.canExport} state={current.state} pending={pending}
    allowEmpty rowLimit={current.preview?.limits.rows} technicalLimits={current.preview?.limits}
    onClose={onClose} onDownload={download} onRefresh={() => { setError(undefined); setRetry(value => value + 1); }}>
    <label className="grid min-w-0 gap-2 text-sm font-semibold">CSV dataset
      <select className={`${fieldClasses} min-h-11 w-full min-w-0 rounded-xl border border-line bg-paper px-3 text-base`}
        value={dataset} disabled={pending} onChange={event => {
          const value = event.target.value;
          if (value !== "summary" && value !== "evidence") throw new Error("Invalid invoice CSV dataset.");
          setError(undefined); setDataset(value);
        }}>
        <option value="summary">Summary table</option>
        <option value="evidence">Selected evidence</option>
      </select>
    </label>
    {error && <FormFeedback kind="error" message={error} />}
    {current.state.kind === "changed" && <button type="button" onClick={onReload}>Reload report access</button>}
    {pending && <button type="button" onClick={() => operation.current?.abort()}>Cancel download</button>}
  </ReportCsvReviewDialog>;
}
