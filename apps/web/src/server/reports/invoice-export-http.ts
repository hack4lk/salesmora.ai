import "server-only";
import { invoiceReportExportInputSchema, invoiceReportExportPreviewSchema, invoiceReportExportGenerationSchema } from "@salesmora/contracts";
import { previewWorkspaceInvoiceExport, exportWorkspaceInvoice } from "./invoice-export";
import { reportExportHttp } from "./report-export-http";

export function invoiceExportHttp(request: Request, mode: "preview" | "download") {
  return reportExportHttp(request, mode, { label: "Invoices", input: invoiceReportExportInputSchema,
    preview: invoiceReportExportPreviewSchema, generation: invoiceReportExportGenerationSchema,
    load: previewWorkspaceInvoiceExport, download: exportWorkspaceInvoice });
}
