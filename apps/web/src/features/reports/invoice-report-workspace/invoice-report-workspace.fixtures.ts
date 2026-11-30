import type { ReportPeriodSelection } from "../report-date-controls/report-date-controls.validation";
import type {
  InvoiceEvidenceKind,
  InvoiceReportEvidencePage,
  InvoiceReportEvidenceRow,
  InvoiceReportMetric,
  InvoiceReportResult,
  InvoiceReportView,
} from "./invoice-report-workspace.validation";

export const invoiceReportToday = "2026-11-28";
export const invoiceReportTimezone = "Europe/Warsaw";
export const invoiceReportScope = "All invoices in the authorized workspace";
export const defaultInvoiceReportPeriod: ReportPeriodSelection = {
  preset: "custom",
  from: "2026-11-01",
  to: "2026-11-28",
};

const issuedRows: InvoiceReportEvidenceRow[] = [
  {
    id: "issued-1048",
    invoiceId: "00000000-0000-4000-8000-000000000148",
    invoiceNumber: "INV-1048",
    label: "Hall renovation",
    customerName: "Jordan Lee",
    kind: "issued",
    issueDate: "2026-11-25",
    dueDate: "2026-12-20",
    status: "unpaid",
    totalCents: 380000,
  },
  {
    id: "issued-1047",
    invoiceId: "00000000-0000-4000-8000-000000000147",
    invoiceNumber: "INV-1047",
    label: "Kitchen repair",
    customerName: "Morgan Lee",
    kind: "issued",
    issueDate: "2026-11-18",
    dueDate: "2026-11-25",
    status: "paid",
    totalCents: 195000,
  },
  {
    id: "issued-1046",
    invoiceId: "00000000-0000-4000-8000-000000000146",
    invoiceNumber: "INV-1046",
    label: "Door replacement",
    customerName: "Elena Ruiz",
    kind: "issued",
    issueDate: "2026-11-08",
    dueDate: "2026-11-10",
    status: "overdue",
    totalCents: 50000,
  },
  {
    id: "issued-1045",
    invoiceId: "00000000-0000-4000-8000-000000000145",
    invoiceNumber: "INV-1045",
    label: "Courtesy visit",
    customerName: "Sam Diaz",
    kind: "issued",
    issueDate: "2026-11-04",
    dueDate: "2026-11-30",
    status: "noPaymentRequired",
    totalCents: 0,
  },
];

const voidedRows: InvoiceReportEvidenceRow[] = [
  {
    id: "voided-1044",
    invoiceId: "00000000-0000-4000-8000-000000000144",
    invoiceNumber: "INV-1044",
    label: "Deck repairs",
    customerName: "Alex Chen",
    kind: "voided",
    issueDate: "2026-11-12",
    voidedDate: "2026-11-21",
    totalCents: 245000,
  },
];

const outstandingRows: InvoiceReportEvidenceRow[] = [
  {
    id: "outstanding-1048",
    invoiceId: "00000000-0000-4000-8000-000000000148",
    invoiceNumber: "INV-1048",
    label: "Hall renovation",
    customerName: "Jordan Lee",
    kind: "outstanding",
    issueDate: "2026-11-25",
    dueDate: "2026-12-20",
    status: "unpaid",
    totalCents: 380000,
  },
  {
    id: "outstanding-1046",
    invoiceId: "00000000-0000-4000-8000-000000000146",
    invoiceNumber: "INV-1046",
    label: "Door replacement",
    customerName: "Elena Ruiz",
    kind: "outstanding",
    issueDate: "2026-11-08",
    dueDate: "2026-11-10",
    status: "overdue",
    totalCents: 50000,
  },
];

const overdueRows: InvoiceReportEvidenceRow[] = [
  {
    id: "overdue-1046",
    invoiceId: "00000000-0000-4000-8000-000000000146",
    invoiceNumber: "INV-1046",
    label: "Door replacement",
    customerName: "Elena Ruiz",
    kind: "overdue",
    issueDate: "2026-11-08",
    dueDate: "2026-11-10",
    totalCents: 50000,
  },
];

const paidRows: InvoiceReportEvidenceRow[] = [
  {
    id: "paid-1047",
    invoiceId: "00000000-0000-4000-8000-000000000147",
    invoiceNumber: "INV-1047",
    label: "Kitchen repair",
    customerName: "Morgan Lee",
    kind: "paid",
    issueDate: "2026-11-18",
    paymentDate: "2026-11-27",
    recordedBy: "Ava Morgan",
    totalCents: 195000,
  },
  {
    id: "paid-1041",
    invoiceId: "00000000-0000-4000-8000-000000000141",
    invoiceNumber: "INV-1041",
    label: "Fence repair",
    customerName: "Jordan Lee",
    kind: "paid",
    issueDate: "2026-10-25",
    paymentDate: "2026-11-12",
    recordedBy: "Ava Morgan",
    totalCents: 220000,
  },
];

const rowsForKind = (kind: InvoiceEvidenceKind) => {
  switch (kind) {
    case "issued":
      return issuedRows;
    case "voided":
      return voidedRows;
    case "outstanding":
      return outstandingRows;
    case "overdue":
      return overdueRows;
    case "paid":
      return paidRows;
  }
};

function metric(count: number, cents: number, canReadMoney: boolean): InvoiceReportMetric {
  return {
    count,
    money: canReadMoney
      ? { kind: "available", cents }
      : {
          kind: "unavailable",
          explanation: "Financial report amount access is unavailable.",
        },
  };
}

function pageForKind(
  kind: InvoiceEvidenceKind,
  canReadMoney: boolean,
  page: number,
  pageSize: number,
  empty = false,
): InvoiceReportEvidencePage {
  const rows = (empty ? [] : rowsForKind(kind)).map((row) => ({
    ...row,
    totalCents: canReadMoney ? row.totalCents : null,
  }));
  const start = (page - 1) * pageSize;
  return {
    kind,
    total: rows.length,
    page,
    pageSize,
    rows: rows.slice(start, start + pageSize),
  };
}

type InvoiceReportFixtureOptions = {
  view: InvoiceReportView;
  evidenceKind?: InvoiceEvidenceKind;
  period?: ReportPeriodSelection;
  canReadMoney?: boolean;
  page?: number;
  pageSize?: number;
  empty?: boolean;
};

export function invoiceReportResponse(
  options: InvoiceReportFixtureOptions & { view: "invoiced" },
): Extract<InvoiceReportResult, { view: "invoiced" }>;
export function invoiceReportResponse(
  options: InvoiceReportFixtureOptions & { view: "outstanding" },
): Extract<InvoiceReportResult, { view: "outstanding" }>;
export function invoiceReportResponse(
  options: InvoiceReportFixtureOptions & { view: "overdue" },
): Extract<InvoiceReportResult, { view: "overdue" }>;
export function invoiceReportResponse(
  options: InvoiceReportFixtureOptions & { view: "paid" },
): Extract<InvoiceReportResult, { view: "paid" }>;
export function invoiceReportResponse(
  options: InvoiceReportFixtureOptions,
): InvoiceReportResult;
export function invoiceReportResponse({
  view,
  evidenceKind,
  period = defaultInvoiceReportPeriod,
  canReadMoney = true,
  page = 1,
  pageSize = 25,
  empty = false,
}: InvoiceReportFixtureOptions): InvoiceReportResult {
  const from = period.preset === "custom" ? period.from : "2026-11-01";
  const to = period.preset === "custom" ? period.to : invoiceReportToday;
  const periodLabel = `${from} to ${to}, both dates included`;
  const common = {
    today: invoiceReportToday,
    timezone: invoiceReportTimezone,
    snapshotLabel: "November 28, 2026 at 11:00",
    scopeLabel: invoiceReportScope,
  };
  if (view === "invoiced") {
    const selected = evidenceKind === "voided" ? "voided" : "issued";
    return {
      ...common,
      view,
      from,
      to,
      periodLabel,
      issued: metric(empty ? 0 : 4, empty ? 0 : 625000, canReadMoney),
      voided: metric(empty ? 0 : 1, empty ? 0 : 245000, canReadMoney),
      evidence: pageForKind(selected, canReadMoney, page, pageSize, empty),
    };
  }
  if (view === "outstanding") {
    return {
      ...common,
      view,
      outstanding: metric(
        empty ? 0 : 2,
        empty ? 0 : 430000,
        canReadMoney,
      ),
      evidence: pageForKind("outstanding", canReadMoney, page, pageSize, empty),
    };
  }
  if (view === "overdue") {
    return {
      ...common,
      view,
      overdue: metric(empty ? 0 : 1, empty ? 0 : 50000, canReadMoney),
      evidence: pageForKind("overdue", canReadMoney, page, pageSize, empty),
    };
  }
  return {
    ...common,
    view,
    from,
    to,
    periodLabel,
    paid: metric(empty ? 0 : 2, empty ? 0 : 415000, canReadMoney),
    evidence: pageForKind("paid", canReadMoney, page, pageSize, empty),
  };
}
