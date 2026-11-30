import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), read: vi.fn(), preview: vi.fn(), download: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../auth/session", () => ({ getSession: mocks.session }));
vi.mock("./store", () => ({ workspaceInvoiceReport: mocks.read }));
vi.mock("./invoice-export", () => ({ previewWorkspaceInvoiceExport: mocks.preview, exportWorkspaceInvoice: mocks.download }));
import { GET } from "../../app/api/reports/invoices/route";
import { POST as previewPost } from "../../app/api/reports/invoices/export/preview/route";
import { POST as downloadPost } from "../../app/api/reports/invoices/export/route";
import { AuthorizationAccessError, ReportExportLimitError } from "@salesmora/data";
import { invoiceReportExportColumns, invoiceReportExportInputSchema } from "@salesmora/contracts";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const query = { workspaceId, view: "invoiced", selected: "issued",
  period: { from: "2026-11-01", to: "2026-11-28" }, page: 1, pageSize: 25 };
const input = invoiceReportExportInputSchema.parse({ query, dataset: "evidence" });
const metadata = { workspaceId, policyRevision: 1, asOf: "2026-11-28T10:00:00.000Z",
  today: "2026-11-28", timezone: "UTC", canReadMoney: false, count: 1,
  limits: { rows: 50000, bytes: 33554432, durationMs: 30000 } };
const preview = { ...metadata, viewerId: "session-user", input, columns: invoiceReportExportColumns(input, false) };
const generation = { ...metadata, id: "00000000-0000-4000-8000-000000000199" };
const readRequest = (value: unknown = query) =>
  new Request(`https://app.example.test/api/reports/invoices?${new URLSearchParams({ query: JSON.stringify(value) })}`);
const exportRequest = (value: unknown = input, origin = "https://app.example.test") =>
  new Request("https://app.example.test/api/reports/invoices/export", { method: "POST",
    headers: { origin, "content-type": "application/json" }, body: JSON.stringify(value) });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
  mocks.session.mockResolvedValue({ user: { id: "session-user" } });
  mocks.read.mockResolvedValue({ report: "fixture" }); mocks.preview.mockResolvedValue(preview);
  mocks.download.mockResolvedValue({ input, id: generation.id, generation,
    stream: new ReadableStream<Uint8Array>({ start(controller) { controller.close(); } }) });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("invoice report HTTP", () => {
  it("binds reads to the session and prevents caching", async () => {
    const response = await GET(readRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.read).toHaveBeenCalledWith("session-user", query);
  });
  it("rejects forged controls, incompatible selections and denied access", async () => {
    for (const value of [{ ...query, canReadMoney: true }, { ...query, selected: "paid" },
      { ...query, pageSize: 1000 }]) expect((await GET(readRequest(value))).status).toBe(422);
    expect(mocks.read).not.toHaveBeenCalled();
    mocks.read.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await GET(readRequest())).status).toBe(404);
  });
  it("validates and authorizes private CSV previews and downloads", async () => {
    expect((await previewPost(exportRequest(input, "https://foreign.test"))).status).toBe(403);
    expect((await previewPost(exportRequest({ ...input, canReadMoney: true }))).status).toBe(422);
    const response = await previewPost(exportRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual(preview);
    const request = exportRequest(), download = await downloadPost(request);
    expect(mocks.download).toHaveBeenCalledWith("session-user", input, request.signal);
    expect(download.status).toBe(200);
    expect(JSON.parse(Buffer.from(download.headers.get("x-report-export")!, "base64url").toString())).toEqual(generation);
    mocks.preview.mockRejectedValueOnce(new ReportExportLimitError());
    expect((await previewPost(exportRequest())).status).toBe(422);
  });
});
