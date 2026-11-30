import "server-only";
import { previewInvoiceReportExport, createInvoiceReportCSVExport } from "@salesmora/data";
import { invoiceReportExportInputSchema, type InvoiceReportExportInput } from "@salesmora/contracts";
import { enabledPermissions } from "../authorization/permissions";
import { database } from "../workspaces/store";
import { requireDefaultInvoiceWorkspace } from "./invoice-workspace";

export async function previewWorkspaceInvoiceExport(userId: string, raw: InvoiceReportExportInput) {
  const input = invoiceReportExportInputSchema.parse(raw);
  await requireDefaultInvoiceWorkspace(userId, input.query.workspaceId);
  return previewInvoiceReportExport(database(), { userId, workspaceId: input.query.workspaceId }, enabledPermissions, input);
}
export async function exportWorkspaceInvoice(userId: string, raw: InvoiceReportExportInput, signal: AbortSignal) {
  const input = invoiceReportExportInputSchema.parse(raw);
  await requireDefaultInvoiceWorkspace(userId, input.query.workspaceId);
  return createInvoiceReportCSVExport(database(), { userId, workspaceId: input.query.workspaceId }, enabledPermissions, input, signal);
}
