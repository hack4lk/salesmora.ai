import { jobDateSchema } from "@salesmora/contracts";
import {
  resolveReportPeriod,
  validReportTimezone,
  type ReportPeriodSelection,
} from "../report-date-controls/report-date-controls.validation";

export const invoiceReportViews = [
  "invoiced",
  "outstanding",
  "overdue",
  "paid",
] as const;
export type InvoiceReportView = (typeof invoiceReportViews)[number];
export const invoiceEvidenceKinds = [
  "issued",
  "voided",
  "outstanding",
  "overdue",
  "paid",
] as const;
export type InvoiceEvidenceKind =
  | "issued"
  | "voided"
  | "outstanding"
  | "overdue"
  | "paid";
export type InvoiceReportMoney =
  | { kind: "available"; cents: number }
  | { kind: "unavailable"; explanation: string };
export type InvoiceReportMetric = {
  count: number;
  money: InvoiceReportMoney;
};
export type InvoiceReportEvidenceRow = {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  label: string;
  customerName: string;
  issueDate: string;
  totalCents: number | null;
} & (
  | {
      kind: "issued";
      dueDate: string;
      status: "unpaid" | "overdue" | "paid" | "noPaymentRequired";
    }
  | { kind: "voided"; voidedDate: string }
  | { kind: "outstanding"; dueDate: string; status: "unpaid" | "overdue" }
  | { kind: "overdue"; dueDate: string }
  | { kind: "paid"; paymentDate: string; recordedBy: string }
);
export type InvoiceReportEvidencePage = {
  kind: InvoiceEvidenceKind;
  total: number;
  page: number;
  pageSize: number;
  rows: readonly InvoiceReportEvidenceRow[];
};
type InvoiceReportResultBase = {
  today: string;
  timezone: string;
  snapshotLabel: string;
  scopeLabel: string;
  evidence: InvoiceReportEvidencePage;
};
export type InvoiceReportResult =
  | (InvoiceReportResultBase & {
      view: "invoiced";
      from: string;
      to: string;
      periodLabel: string;
      issued: InvoiceReportMetric;
      voided: InvoiceReportMetric;
    })
  | (InvoiceReportResultBase & {
      view: "outstanding";
      outstanding: InvoiceReportMetric;
    })
  | (InvoiceReportResultBase & {
      view: "overdue";
      overdue: InvoiceReportMetric;
    })
  | (InvoiceReportResultBase & {
      view: "paid";
      from: string;
      to: string;
      periodLabel: string;
      paid: InvoiceReportMetric;
    });

const isCount = (value: number) =>
  Number.isSafeInteger(value) && value >= 0;
const isPositiveCount = (value: number) =>
  Number.isSafeInteger(value) && value > 0;
const isDate = (value: string) =>
  !value.startsWith("0000") && jobDateSchema.safeParse(value).success;
const isSafeText = (value: string, limit: number) =>
  value.trim().length > 0 &&
  value.length <= limit &&
  !/[\u0000-\u001f\u007f]/.test(value);

function validMoney(
  money: InvoiceReportMoney,
  canReadMoney: boolean,
): boolean {
  if (money.kind === "unavailable") {
    return !canReadMoney && isSafeText(money.explanation, 200);
  }
  return (
    canReadMoney &&
    isCount(money.cents)
  );
}

function validRow(
  row: InvoiceReportEvidenceRow,
  kind: InvoiceEvidenceKind,
  result: InvoiceReportResult,
  canReadMoney: boolean,
): boolean {
  if (
    row.kind !== kind ||
    !isSafeText(row.id, 128) ||
    !isSafeText(row.invoiceId, 128) ||
    !isSafeText(row.invoiceNumber, 120) ||
    !isSafeText(row.label, 200) ||
    !isSafeText(row.customerName, 200) ||
    !isDate(row.issueDate) ||
    row.issueDate > result.today ||
    (row.totalCents === null
      ? canReadMoney
      : !canReadMoney ||
        !isCount(row.totalCents) ||
        row.totalCents > 100_000_000_000)
  ) {
    return false;
  }

  if (row.kind === "issued") {
    const validPaymentStatus =
      row.totalCents === null
        ? true
        : row.totalCents === 0
          ? row.status === "noPaymentRequired"
          : row.status !== "noPaymentRequired";
    return (
      result.view === "invoiced" &&
      row.issueDate >= result.from &&
      row.issueDate <= result.to &&
      isDate(row.dueDate) &&
      validPaymentStatus &&
      (row.status !== "overdue" || row.dueDate < result.today) &&
      (row.status !== "unpaid" || row.dueDate >= result.today)
    );
  }
  if (row.kind === "voided") {
    return (
      result.view === "invoiced" &&
      row.issueDate >= result.from &&
      row.issueDate <= result.to &&
      isDate(row.voidedDate) &&
      row.voidedDate <= result.today
    );
  }
  if (row.kind === "outstanding") {
    return (
      result.view === "outstanding" &&
      row.totalCents !== 0 &&
      isDate(row.dueDate) &&
      (row.status === "overdue"
        ? row.dueDate < result.today
        : row.dueDate >= result.today)
    );
  }
  if (row.kind === "overdue") {
    return (
      result.view === "overdue" &&
      row.totalCents !== 0 &&
      isDate(row.dueDate) &&
      row.dueDate < result.today
    );
  }
  return (
    result.view === "paid" &&
    row.totalCents !== 0 &&
    isDate(row.paymentDate) &&
    row.paymentDate >= result.from &&
    row.paymentDate <= result.to &&
    isSafeText(row.recordedBy, 200)
  );
}

function validMetricPage(
  metric: InvoiceReportMetric,
  evidence: InvoiceReportEvidencePage,
  kind: InvoiceEvidenceKind,
  result: InvoiceReportResult,
  canReadMoney: boolean,
): boolean {
  if (
    !isCount(metric.count) ||
    !validMoney(metric.money, canReadMoney) ||
    evidence.kind !== kind ||
    evidence.total !== metric.count ||
    !isCount(evidence.total) ||
    !isPositiveCount(evidence.page) ||
    !isPositiveCount(evidence.pageSize) ||
    evidence.page > Math.max(1, Math.ceil(evidence.total / evidence.pageSize)) ||
    evidence.rows.length !==
      Math.min(
        evidence.pageSize,
        Math.max(0, evidence.total - (evidence.page - 1) * evidence.pageSize),
      ) ||
    new Set(evidence.rows.map((row) => row.id)).size !== evidence.rows.length ||
    !evidence.rows.every((row) => validRow(row, kind, result, canReadMoney))
  ) {
    return false;
  }
  if (metric.money.kind === "unavailable") return true;
  const observed = evidence.rows.reduce(
    (sum, row) => sum + (row.totalCents ?? 0),
    0,
  );
  return (
    Number.isSafeInteger(observed) &&
    observed <= metric.money.cents &&
    (evidence.total !== evidence.rows.length ||
      observed === metric.money.cents)
  );
}

function validMetric(
  metric: InvoiceReportMetric,
  canReadMoney: boolean,
) {
  return isCount(metric.count) && validMoney(metric.money, canReadMoney);
}

export function validInvoiceReportResult(
  result: InvoiceReportResult,
  view: InvoiceReportView,
  period: ReportPeriodSelection,
  canReadMoney: boolean,
  today: string,
  timezone: string,
): boolean {
  if (
    result.view !== view ||
    !isDate(result.today) ||
    result.today !== today ||
    result.timezone !== timezone ||
    !validReportTimezone(timezone) ||
    !isSafeText(result.snapshotLabel, 200) ||
    !isSafeText(result.scopeLabel, 4000)
  ) {
    return false;
  }
  const range = resolveReportPeriod(period, today, "history").range;
  switch (result.view) {
    case "invoiced":
      if (
        view !== "invoiced" ||
        !range ||
        result.from !== range.from ||
        result.to !== range.to ||
        !isSafeText(result.periodLabel, 200)
      ) {
        return false;
      }
      return (
        validMetric(result.issued, canReadMoney) &&
        validMetric(result.voided, canReadMoney) &&
        (result.evidence.kind === "issued"
          ? validMetricPage(
              result.issued,
              result.evidence,
              "issued",
              result,
              canReadMoney,
            )
          : validMetricPage(
              result.voided,
              result.evidence,
              "voided",
              result,
              canReadMoney,
            ))
      );
    case "outstanding":
      if (view !== "outstanding") return false;
      return validMetricPage(
        result.outstanding,
        result.evidence,
        "outstanding",
        result,
        canReadMoney,
      );
    case "overdue":
      if (view !== "overdue") return false;
      return validMetricPage(
        result.overdue,
        result.evidence,
        "overdue",
        result,
        canReadMoney,
      );
    case "paid":
      if (
        view !== "paid" ||
        !range ||
        result.from !== range.from ||
        result.to !== range.to ||
        !isSafeText(result.periodLabel, 200)
      ) {
        return false;
      }
      return validMetricPage(result.paid, result.evidence, "paid", result, canReadMoney);
  }
}
