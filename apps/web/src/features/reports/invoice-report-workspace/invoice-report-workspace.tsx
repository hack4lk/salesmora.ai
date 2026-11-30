"use client";

import { useId, useRef } from "react";
import {
  FormFeedback,
  formatMoney,
  HelpTooltip,
} from "@salesmora/ui";
import { ReportDateControls } from "../report-date-controls/report-date-controls";
import type { ReportPeriodSelection } from "../report-date-controls/report-date-controls.validation";
import { ReportEvidenceTable } from "../report-evidence-table/report-evidence-table";
import type {
  ReportEvidenceColumn,
  ReportEvidenceRow,
} from "../report-evidence-table/report-evidence-table";
import { ReportResultState } from "../report-result-state/report-result-state";
import {
  ReportSummary,
  type ReportSummaryMetric,
} from "../report-summary/report-summary";
import { invoiceReportWorkspaceData as copy } from "./invoice-report-workspace.data";
import {
  invoiceEvidenceKinds,
  invoiceReportViews,
  validInvoiceReportResult,
  type InvoiceEvidenceKind,
  type InvoiceReportEvidenceRow,
  type InvoiceReportMoney,
  type InvoiceReportResult,
  type InvoiceReportView,
} from "./invoice-report-workspace.validation";

export type InvoiceReportState =
  | { kind: "loading" }
  | { kind: "error"; message?: string }
  | { kind: "ready"; result: InvoiceReportResult };
export type InvoiceReportWorkspaceProps = {
  state: InvoiceReportState;
  view: InvoiceReportView;
  availableViews: readonly InvoiceReportView[];
  period: ReportPeriodSelection;
  today: string;
  timezone: string;
  scopeLabel: string;
  canRead: boolean;
  canReadMoney: boolean;
  canExport: boolean;
  pending?: boolean;
  onViewChange: (view: InvoiceReportView) => void;
  onPeriodApply: (period: ReportPeriodSelection) => void;
  onEvidence: (kind: InvoiceEvidenceKind) => void;
  onRecord: (invoiceId: string) => void;
  onExport: () => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRetry: () => void;
};

const isPeriodView = (
  view: InvoiceReportView,
): view is "invoiced" | "paid" => view === "invoiced" || view === "paid";

function validViews(views: readonly InvoiceReportView[]) {
  return (
    new Set(views).size === views.length &&
    views.every((view) => invoiceReportViews.includes(view))
  );
}

function isInvoiceEvidenceKind(value: string): value is InvoiceEvidenceKind {
  return invoiceEvidenceKinds.some((kind) => kind === value);
}

function invoiceMoneyMetric(
  id: string,
  countLabel: string,
  valueLabel: string,
  count: number,
  money: InvoiceReportMoney,
  description: string,
  evidenceId: InvoiceEvidenceKind,
  canReadMoney: boolean,
  dateBasisLabel: string,
): ReportSummaryMetric[] {
  return [
    {
      id: `${id}-count`,
      label: countLabel,
      value: { kind: "count", value: count },
      description,
      dateBasisLabel,
      evidenceId,
    },
    {
      id: `${id}-value`,
      label: valueLabel,
      value:
        canReadMoney && money.kind === "available"
          ? {
              kind: "formatted",
              displayValue: formatMoney(money.cents),
            }
          : {
              kind: "unavailable",
              reason:
                money.kind === "unavailable"
                  ? money.explanation
                  : copy.unavailableMoney,
            },
      description,
      dateBasisLabel,
      evidenceId,
    },
  ];
}

function metricsFor(
  result: InvoiceReportResult,
  canReadMoney: boolean,
): ReportSummaryMetric[] {
  const dateBasisLabel = copy.dateBasis[result.view];
  if (result.view === "invoiced") {
    return [
      ...invoiceMoneyMetric(
        "issued",
        "Issued invoices",
        "Invoiced value",
        result.issued.count,
        result.issued.money,
        copy.metricDescriptions.issuedValue,
        "issued",
        canReadMoney,
        dateBasisLabel,
      ),
      ...invoiceMoneyMetric(
        "voided",
        "Currently void",
        "Voided value",
        result.voided.count,
        result.voided.money,
        copy.metricDescriptions.voidedValue,
        "voided",
        canReadMoney,
        dateBasisLabel,
      ),
    ];
  }
  if (result.view === "outstanding") {
    return invoiceMoneyMetric(
      "outstanding",
      "Outstanding",
      "Full amount due",
      result.outstanding.count,
      result.outstanding.money,
      copy.metricDescriptions.outstandingValue,
      "outstanding",
      canReadMoney,
      dateBasisLabel,
    );
  }
  if (result.view === "overdue") {
    return invoiceMoneyMetric(
      "overdue",
      "Overdue",
      "Full amount overdue",
      result.overdue.count,
      result.overdue.money,
      copy.metricDescriptions.overdueValue,
      "overdue",
      canReadMoney,
      dateBasisLabel,
    );
  }
  return invoiceMoneyMetric(
    "paid",
    "Manually paid",
    "Recorded payments",
    result.paid.count,
    result.paid.money,
    copy.metricDescriptions.paidValue,
    "paid",
    canReadMoney,
    dateBasisLabel,
  );
}

function evidenceKind(result: InvoiceReportResult) {
  return result.evidence.kind;
}

function columnsFor(
  kind: InvoiceEvidenceKind,
  canReadMoney: boolean,
): ReportEvidenceColumn[] {
  const common = [
    { id: "customer", label: copy.columns.customer },
    { id: "issueDate", label: copy.columns.issueDate },
  ];
  if (kind === "issued") {
    return [
      ...common,
      { id: "status", label: copy.columns.currentStatus },
      ...(canReadMoney
        ? [{ id: "amount", label: copy.columns.issuedTotal }]
        : []),
    ];
  }
  if (kind === "voided") {
    return [
      ...common,
      { id: "voidedDate", label: copy.columns.voidedDate },
      ...(canReadMoney
        ? [{ id: "amount", label: copy.columns.issuedTotal }]
        : []),
    ];
  }
  if (kind === "outstanding") {
    return [
      ...common,
      { id: "dueDate", label: copy.columns.dueDate },
      { id: "status", label: copy.columns.currentStatus },
      ...(canReadMoney
        ? [{ id: "amount", label: copy.columns.fullAmountDue }]
        : []),
    ];
  }
  if (kind === "overdue") {
    return [
      ...common,
      { id: "dueDate", label: copy.columns.dueDate },
      ...(canReadMoney
        ? [{ id: "amount", label: copy.columns.overdueAmount }]
        : []),
    ];
  }
  return [
    { id: "customer", label: copy.columns.customer },
    { id: "paymentDate", label: copy.columns.paymentDate },
    { id: "recordedBy", label: copy.columns.recordedBy },
    ...(canReadMoney
      ? [{ id: "amount", label: copy.columns.fullPayment }]
      : []),
  ];
}

function formatStatus(status: string) {
  return status in copy.statuses
    ? copy.statuses[status as keyof typeof copy.statuses]
    : status;
}

function formatEvidenceRows(
  rows: readonly InvoiceReportEvidenceRow[],
  kind: InvoiceEvidenceKind,
  canReadMoney: boolean,
): ReportEvidenceRow[] {
  return rows.map((row) => {
    const cells: Record<string, string | null> = {
      customer: row.customerName,
      issueDate: row.issueDate,
    };
    if (row.kind === "issued") {
      cells.status = formatStatus(row.status);
      if (canReadMoney) cells.amount = formatMoney(row.totalCents ?? 0);
    } else if (row.kind === "voided") {
      cells.voidedDate = row.voidedDate;
      if (canReadMoney) cells.amount = formatMoney(row.totalCents ?? 0);
    } else if (row.kind === "outstanding") {
      cells.dueDate = row.dueDate;
      cells.status = formatStatus(row.status);
      if (canReadMoney) cells.amount = formatMoney(row.totalCents ?? 0);
    } else if (row.kind === "overdue") {
      cells.dueDate = row.dueDate;
      if (canReadMoney) cells.amount = formatMoney(row.totalCents ?? 0);
    } else {
      cells.customer = row.customerName;
      cells.paymentDate = row.paymentDate;
      cells.recordedBy = row.recordedBy;
      if (canReadMoney) cells.amount = formatMoney(row.totalCents ?? 0);
    }
    return {
      id: row.id,
      label: `${row.invoiceNumber} / ${row.label}`,
      recordId: row.invoiceId,
      cells,
    };
  });
}

export function InvoiceReportWorkspace({
  state,
  view,
  availableViews,
  period,
  today,
  timezone,
  scopeLabel,
  canRead,
  canReadMoney,
  canExport,
  pending = false,
  onViewChange,
  onPeriodApply,
  onEvidence,
  onRecord,
  onExport,
  onPageChange,
  onPageSizeChange,
  onRetry,
}: InvoiceReportWorkspaceProps) {
  const id = useId();
  const tabList = useRef<HTMLDivElement>(null);
  if (!canRead)
    return (
      <FormFeedback kind="error" message={copy.denied} />
    );
  const hasValidViews = validViews(availableViews);
  const selectedViewAvailable = availableViews.includes(view);
  const readyResult = state.kind === "ready" ? state.result : undefined;
  const validResult =
    readyResult !== undefined &&
    validInvoiceReportResult(
      readyResult,
      view,
      period,
      canReadMoney,
      today,
      timezone,
    ) &&
    readyResult.scopeLabel === scopeLabel;
  const resultState = state.kind === "loading" || state.kind === "error"
    ? state
    : readyResult && !validResult
      ? { kind: "error" as const, message: copy.invalidResult }
      : undefined;
  const evidenceActions = {
    canRead: true,
    canExport,
    canEdit: false,
    pending,
    onRecord,
    onExport,
    onPageChange,
    onPageSizeChange,
    onRetry,
    onEdit: () => undefined,
  };
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid w-full min-w-0 gap-6 text-ink"
    >
      <header className="grid min-w-0 gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <h1 id={`${id}-title`} className="m-0 text-2xl font-semibold">
            {copy.title}
          </h1>
          <HelpTooltip
            label="About invoice reporting"
            paragraphs={[...copy.help, scopeLabel]}
          />
        </div>
      </header>
      {!hasValidViews ? (
        <FormFeedback kind="error" message={copy.invalidViews} />
      ) : !selectedViewAvailable ? (
        <FormFeedback kind="error" message={copy.unavailableView} />
      ) : (
        <>
          <div
            ref={tabList}
            role="tablist"
            aria-label={copy.tabsLabel}
            className="flex min-w-0 flex-wrap gap-2 border-b border-line"
          >
            {invoiceReportViews
              .filter((item) => availableViews.includes(item))
              .map((item) => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  id={`${id}-tab-${item}`}
                  aria-controls={`${id}-panel`}
                  aria-selected={view === item}
                  tabIndex={view === item ? 0 : -1}
                  disabled={pending}
                  onClick={() => {
                    if (!pending && view !== item) onViewChange(item);
                  }}
                  onKeyDown={(event) => {
                    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                    event.preventDefault();
                    const available = invoiceReportViews.filter((candidate) =>
                      availableViews.includes(candidate),
                    );
                    const index = available.indexOf(item);
                    const next =
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? available.length - 1
                          : (index +
                              (event.key === "ArrowRight" ? 1 : -1) +
                              available.length) %
                            available.length;
                    const nextView = available[next];
                    tabList.current
                      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                      [next]?.focus();
                    if (!pending && nextView !== undefined) onViewChange(nextView);
                  }}
                  className={`min-h-11 rounded-t-lg border-b-[3px] px-3 py-2 text-sm font-semibold focus-visible:focus-ring disabled:opacity-50 ${
                    view === item
                      ? "border-primary text-ink"
                      : "border-transparent text-muted hover:bg-canvas"
                  }`}
                >
                  {copy.views[item]}
                </button>
              ))}
          </div>
          <div
            id={`${id}-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-${view}`}
            tabIndex={0}
            className="grid min-w-0 gap-6 focus-visible:focus-ring"
          >
            {isPeriodView(view) && (
              <ReportDateControls
                value={period}
                context="history"
                today={today}
                timezone={timezone}
                pending={pending}
                onApply={onPeriodApply}
              />
            )}
            {view !== "invoiced" && view !== "paid" && readyResult && (
              <p className="m-0 text-sm text-muted wrap-anywhere">
                {readyResult.snapshotLabel} / {timezone}
              </p>
            )}
            {resultState ? (
              <ReportResultState
                state={resultState}
                canRead
                canEdit={false}
                pending={pending}
                onRetry={onRetry}
                onEdit={() => undefined}
              />
            ) : validResult && readyResult ? (
              <>
                <ReportSummary
                  canRead
                  hideHeader
                  fourColumns
                  metricLabelPosition="above"
                  metrics={metricsFor(readyResult, canReadMoney)}
                  snapshotLabel={readyResult.snapshotLabel}
                  scopeLabel={readyResult.scopeLabel}
                  pending={pending}
                  onEvidence={(kind) => {
                    if (isInvoiceEvidenceKind(kind)) onEvidence(kind);
                  }}
                />
                <ReportEvidenceTable
                  viewLabel={copy.evidence[readyResult.evidence.kind]}
                  columns={columnsFor(
                    evidenceKind(readyResult),
                    canReadMoney,
                  )}
                  rows={formatEvidenceRows(
                    readyResult.evidence.rows,
                    evidenceKind(readyResult),
                    canReadMoney,
                  )}
                  total={readyResult.evidence.total}
                  page={readyResult.evidence.page}
                  pageSize={readyResult.evidence.pageSize}
                  {...evidenceActions}
                />
              </>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
