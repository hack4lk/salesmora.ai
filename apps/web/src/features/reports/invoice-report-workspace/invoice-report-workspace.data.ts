export const invoiceReportWorkspaceData = {
  title: "Invoice reporting",
  views: {
    invoiced: "Invoiced",
    outstanding: "Outstanding",
    overdue: "Overdue",
    paid: "Manually paid",
  },
  tabsLabel: "Invoice report views",
  invalidViews: "Authorized invoice report views are inconsistent. Reload the report.",
  unavailableView:
    "The selected invoice report view is no longer available under current access.",
  invalidResult:
    "Invoice report results do not match the current period, scope, totals or evidence. Reload the report.",
  denied: "Your current access does not allow invoice reports.",
  help: [
    "Invoiced includes currently non-void invoices issued during the selected period. Current voids are shown separately.",
    "Outstanding and overdue are current snapshots, independent of the selected period. Overdue is a subset of outstanding.",
    "Manually paid shows active, non-reversed payment records by payment date. These are not verified settlements or recognized revenue.",
    "Invoice values are separate from estimate commitments.",
  ],
  dateBasis: {
    invoiced: "Issue date / selected period",
    outstanding: "Current snapshot",
    overdue: "Current snapshot",
    paid: "Payment date / selected period",
  },
  metricDescriptions: {
    issuedValue: "Currently non-void invoices issued in the selected period.",
    voidedValue: "Invoices currently void; excluded from issued totals.",
    outstandingValue: "Full issued totals for unpaid and overdue invoices.",
    overdueValue: "Full amount due on overdue invoices.",
    paidValue: "Active, non-reversed payment records in the selected period.",
  },
  unavailableMoney:
    "Invoice amounts require the View financial reports permission in Settings → Permissions.",
  evidence: {
    issued: "Current non-void issued invoices",
    voided: "Currently void invoices excluded from issued totals",
    outstanding: "Current outstanding invoices",
    overdue: "Current overdue invoices",
    paid: "Currently valid manually recorded payments",
  },
  columns: {
    invoice: "Invoice",
    customer: "Customer",
    issueDate: "Issue date",
    dueDate: "Due date",
    currentStatus: "Current status",
    voidedDate: "Voided date",
    paymentDate: "Payment date",
    recordedBy: "Recorded by",
    issuedTotal: "Issued total",
    fullAmountDue: "Full amount due",
    overdueAmount: "Full amount overdue",
    fullPayment: "Full payment",
  },
  statuses: {
    unpaid: "Unpaid",
    overdue: "Overdue",
    paid: "Paid",
    noPaymentRequired: "No payment required",
  },
} as const;
