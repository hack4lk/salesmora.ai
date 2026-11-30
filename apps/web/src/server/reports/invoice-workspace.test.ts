import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ workspace: vi.fn(), authorized: vi.fn(), preview: vi.fn(), download: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../workspaces/store", () => ({ findWorkspaceRecord: mocks.workspace, database: () => "database" }));
vi.mock("../authorization/permissions", () => ({ authorizedWorkspace: mocks.authorized, enabledPermissions: [] }));
vi.mock("@salesmora/data", async original => ({ ...await original<typeof import("@salesmora/data")>(),
  previewInvoiceReportExport: mocks.preview, createInvoiceReportCSVExport: mocks.download }));
import { workspaceInvoiceReport, initialWorkspaceInvoiceReport } from "./store";
import { previewWorkspaceInvoiceExport, exportWorkspaceInvoice } from "./invoice-export";
import { AuthorizationAccessError, WorkspaceSuspendedError } from "@salesmora/data";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const query = { workspaceId, view: "invoiced" as const, selected: "issued" as const,
  period: { from: "2026-11-01", to: "2026-11-28" }, page: 1, pageSize: 25 as const };
const input = { query, dataset: "evidence" as const };
beforeEach(() => {
  vi.clearAllMocks(); mocks.workspace.mockResolvedValue({ id: workspaceId, suspendedAt: null });
  mocks.authorized.mockResolvedValue("report"); mocks.preview.mockResolvedValue("preview"); mocks.download.mockResolvedValue("csv");
});
describe("invoice reporting default workspace", () => {
  it("binds reads and exports to the session user's default workspace", async () => {
    expect(await workspaceInvoiceReport("viewer", query)).toBe("report");
    expect(await initialWorkspaceInvoiceReport("viewer", workspaceId)).toBe("report");
    expect(await previewWorkspaceInvoiceExport("viewer", input)).toBe("preview");
    expect(await exportWorkspaceInvoice("viewer", input, new AbortController().signal)).toBe("csv");
    expect(mocks.workspace).toHaveBeenCalledTimes(4);
    expect(mocks.workspace).toHaveBeenCalledWith("viewer");
  });
  it("denies missing, non-default and suspended workspaces before any data access", async () => {
    for (const workspace of [null, { id: "00000000-0000-4000-8000-000000000102", suspendedAt: null }]) {
      mocks.workspace.mockResolvedValue(workspace);
      await expect(workspaceInvoiceReport("viewer", query)).rejects.toBeInstanceOf(AuthorizationAccessError);
      await expect(previewWorkspaceInvoiceExport("viewer", input)).rejects.toBeInstanceOf(AuthorizationAccessError);
      await expect(exportWorkspaceInvoice("viewer", input, new AbortController().signal)).rejects.toBeInstanceOf(AuthorizationAccessError);
    }
    mocks.workspace.mockResolvedValue({ id: workspaceId, suspendedAt: new Date() });
    await expect(initialWorkspaceInvoiceReport("viewer", workspaceId)).rejects.toBeInstanceOf(WorkspaceSuspendedError);
    expect(mocks.authorized).not.toHaveBeenCalled();
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.download).not.toHaveBeenCalled();
  });
});
