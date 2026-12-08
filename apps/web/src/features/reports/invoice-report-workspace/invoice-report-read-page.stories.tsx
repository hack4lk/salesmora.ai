import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import {
  invoiceReportExportColumns, invoiceReportExportInputSchema, invoiceReportQuerySchema,
  invoiceReportReadResultSchema, type InvoiceReportQuery,
} from "@salesmora/contracts";
import { reportSnapshotDecorator } from "../report-snapshot.story-helpers";
import { reportEvidenceTableData } from "../report-evidence-table/report-evidence-table.data";
import { selectMetricEvidence } from "../report-summary/report-summary.story-helpers";
import { InvoiceReportReadPage } from "./invoice-report-read-page";
import { invoiceReportResponse, invoiceReportToday } from "./invoice-report-workspace.fixtures";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const viewerId = "viewer";
const initialQuery = invoiceReportQuerySchema.parse({
  workspaceId, view: "invoiced", selected: "issued",
  period: { from: "2026-11-01", to: invoiceReportToday }, page: 1, pageSize: 25,
});
function response(query: InvoiceReportQuery, canReadMoney = true, canExport = true) {
  const report = invoiceReportResponse({ view: query.view, evidenceKind: query.selected,
    period: { preset: "custom", ...query.period }, page: query.page, pageSize: query.pageSize, canReadMoney });
  return invoiceReportReadResultSchema.parse({
    workspaceId, viewerId, policyRevision: 1, asOf: "2026-11-28T10:00:00.000Z",
    query, canReadMoney, canExport,
    report: { ...report, evidence: { ...report.evidence,
      rows: report.evidence.rows.map(row => ({ ...row, id: row.invoiceId })) } },
  });
}
let requests: InvoiceReportQuery[] = [];
const meta = {
  title: "Reports/InvoiceReportReadPage", component: InvoiceReportReadPage,
  decorators: [reportSnapshotDecorator], parameters: { layout: "fullscreen" },
  args: { initial: response(initialQuery), onRecord: fn(), onReload: fn() },
  beforeEach: ({ args }) => {
    requests = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith("/api/reports/invoices/export")) {
        const request = invoiceReportExportInputSchema.parse(JSON.parse(String(init?.body)));
        const report = response(request.query, args.initial.canReadMoney);
        const columns = invoiceReportExportColumns(request, args.initial.canReadMoney);
        const metadata = { workspaceId, policyRevision: 1, asOf: report.asOf, today: report.report.today,
          timezone: report.report.timezone, canReadMoney: report.canReadMoney,
          count: request.dataset === "summary" ? 1 : report.report.evidence.total,
          limits: { rows: 50000, bytes: 33554432, durationMs: 30000 } };
        if (url.endsWith("/preview")) return Response.json({ ...metadata, viewerId, input: request, columns });
        const generation = { ...metadata, id: "00000000-0000-4000-8000-000000000199" };
        const body = "\uFEFF" + columns.map(column => `"${column}"`).join(",") + "\r\n" +
          Array.from({ length: metadata.count }, () => columns.map(() => '"fixture"').join(",") + "\r\n").join("");
        return new Response(body, { headers: { "content-type": "text/csv; charset=utf-8",
          "x-report-export": btoa(JSON.stringify(generation)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "") } });
      }
      if (!url.startsWith("/api/reports/invoices?")) return original(input, init);
      const query = invoiceReportQuerySchema.parse(JSON.parse(new URL(url, "http://localhost").searchParams.get("query")!));
      requests.push(query);
      return Response.json(response(query, args.initial.canReadMoney, args.initial.canExport));
    };
    return () => { globalThis.fetch = original; };
  },
} satisfies Meta<typeof InvoiceReportReadPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ReportingAndCsv: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement), body = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByRole("heading", { name: "Invoice reporting" })).toBeVisible();
    await expect(canvas.queryByText(/Amounts use immutable issuance totals or currently valid payment records/)).not.toBeInTheDocument();
    await expect(canvas.getAllByText("Current non-void issued invoices").some(element => element.offsetParent !== null)).toBe(true);
    await userEvent.click(canvas.getByRole("button", { name: "View record: INV-1048 / Hall renovation" }));
    expect(args.onRecord).toHaveBeenCalledWith("00000000-0000-4000-8000-000000000148");
    await userEvent.click(canvas.getByRole("tab", { name: "Outstanding" }));
    await waitFor(() => expect(requests.at(-1)).toMatchObject({ view: "outstanding", selected: "outstanding" }));
    await waitFor(() => expect(canvas.getByRole("group", { name: "Full amount due" })).toHaveTextContent("$4,300.00"));
    await userEvent.click(canvas.getByRole("button", { name: "Preview CSV" }));
    await userEvent.selectOptions(body.getByRole("combobox", { name: "CSV dataset" }), "evidence");
    await waitFor(() => expect(body.getByText("salesmora-outstanding-evidence-2026-11-28.csv")).toBeVisible());
    await expect(body.getByRole("button", { name: "Download CSV" })).toBeEnabled();
    await userEvent.click(body.getByRole("button", { name: "Download CSV" }));
    await waitFor(() => expect(body.queryByRole("alertdialog")).not.toBeInTheDocument());
  },
};

export const AmountsWithheld: Story = {
  args: { initial: response(initialQuery, false) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText("$6,250.00")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("tab", { name: "Manually paid" }));
    await waitFor(() => expect(requests.at(-1)).toMatchObject({ view: "paid" }));
    await expect(canvas.getAllByText("Ava Morgan").some(element => element.offsetParent !== null)).toBe(true);
  },
};

export const ExportUnavailable: Story = {
  args: { initial: response(initialQuery, true, false) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Preview CSV" })).toBeDisabled();
    await expect(canvas.queryByText(reportEvidenceTableData.exportDenied)).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("tab", { name: "Outstanding" }));
    await waitFor(() => expect(canvas.getByRole("group", { name: "Full amount due" })).toHaveTextContent("$4,300.00"));
    await expect(canvas.getByRole("button", { name: "Preview CSV" })).toBeDisabled();
    await expect(canvas.queryByText(reportEvidenceTableData.exportDenied)).not.toBeInTheDocument();
  },
};

export const VoidAndOverdueEvidence: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectMetricEvidence(canvasElement, "Currently void");
    await waitFor(() => expect(requests.at(-1)).toMatchObject({ view: "invoiced", selected: "voided" }));
    await waitFor(() => expect(canvas.getByRole("button", { name: "View record: INV-1044 / Deck repairs" })).toBeVisible());
    await userEvent.click(canvas.getByRole("tab", { name: "Overdue" }));
    await waitFor(() => expect(requests.at(-1)).toMatchObject({ view: "overdue", selected: "overdue" }));
    await waitFor(() => expect(canvas.getByRole("group", { name: "Full amount overdue" })).toHaveTextContent("$500.00"));
  },
};
