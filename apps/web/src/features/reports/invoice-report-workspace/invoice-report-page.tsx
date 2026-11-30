"use client";

import {
  InvoiceReportWorkspace,
  type InvoiceReportWorkspaceProps,
} from "./invoice-report-workspace";

export function InvoiceReportPage(props: InvoiceReportWorkspaceProps) {
  return (
    <main className="grid min-w-0 gap-6 p-4 sm:p-8">
      <InvoiceReportWorkspace {...props} />
    </main>
  );
}
