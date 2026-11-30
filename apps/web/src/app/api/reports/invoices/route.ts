import { invoiceReportQuerySchema } from "@salesmora/contracts";
import { workspaceInvoiceReport } from "../../../../server/reports/store";
import { readReportHttp } from "../../../../server/reports/http";

export function GET(request: Request) {
  return readReportHttp(request, { name: "Invoices", parseQuery: raw => invoiceReportQuerySchema.safeParse(raw),
    read: workspaceInvoiceReport });
}
