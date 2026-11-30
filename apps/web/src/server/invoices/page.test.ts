import { beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { invoicePaperDraftFixture, invoicePaperIssuedFixture } from "../../features/invoices/invoice-paper/invoice-paper.data";
import type { InvoicePaperSource } from "../../features/invoices/invoice-paper/invoice-paper.preview";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  session: vi.fn(), workspace: vi.fn(), authorization: vi.fn(), scope: vi.fn(), authorize: vi.fn(), navigation: vi.fn(),
  preview: vi.fn(), chat: vi.fn(),
  notFound: vi.fn(() => { throw new Error("not-found"); }),
  redirect: vi.fn((href: string) => { throw new Error(`redirect:${href}`); }),
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@salesmora/domain", async importOriginal => ({
  ...await importOriginal<typeof import("@salesmora/domain")>(),
  authorize: mocks.authorize, resolveAuthorizedCollectionScope: mocks.scope,
}));
vi.mock("@salesmora/data", async importOriginal => ({
  ...await importOriginal<typeof import("@salesmora/data")>(), readInvoicePreview: mocks.preview,
}));
vi.mock("../auth/auth", () => ({ auth: {} }));
vi.mock("../auth/session", () => ({ getSession: mocks.session }));
vi.mock("../workspaces/store", () => ({ findWorkspace: mocks.workspace, database: vi.fn() }));
vi.mock("../authorization/permissions", () => ({
  enabledPermissions: ["invoices.read"], workspaceAuthorization: mocks.authorization,
  workspaceCapabilities: () => ({ assistant: true }), workspaceNavigationPages: mocks.navigation,
}));
vi.mock("../chat/config", () => ({ workspaceChatAvailable: mocks.chat }));
vi.mock("../../features/workspace/workspace-shell/workspace-shell", () => ({ WorkspaceShell: () => null }));
vi.mock("../../features/invoices/invoice-app-route/invoice-app-route", () => ({ InvoiceAppRoute: () => null }));
vi.mock("../../features/invoices/invoice-preview-page/invoice-preview-page", () => ({ InvoicePreviewPage: () => null }));

import { AuthorizationAccessError } from "@salesmora/data";
import { renderInvoicePage } from "./page";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const invoiceId = "00000000-0000-4000-8000-000000000102";

function child(element: ReactElement) {
  if (!isValidElement<{ children: ReactElement<{ allowedKinds: string[] }> }>(element)) throw new Error("Expected workspace shell.");
  return element.props.children;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ user: { id: "viewer", name: "Viewer", email: "viewer@example.test" } });
  mocks.workspace.mockResolvedValue({ id: workspaceId, businessName: "Fixture" });
  mocks.authorization.mockResolvedValue({ membership: { role: "owner" } });
  mocks.navigation.mockResolvedValue(["home", "invoices"]);
  mocks.scope.mockReturnValue({ allowed: true, scope: "workspace" });
  mocks.authorize.mockReturnValue({ allowed: true });
  mocks.chat.mockResolvedValue(false);
  mocks.preview.mockResolvedValue({ invoiceId, source: invoicePaperDraftFixture });
});

describe("invoice application pages", () => {
  it("uses the default workspace and passes only authorized creation kinds", async () => {
    mocks.scope.mockImplementation((_context, permission) => permission === "leads.read"
      ? { allowed: false } : { allowed: true, scope: "workspace" });
    const shell = await renderInvoicePage("list", { workspace: workspaceId });
    expect(shell.props.currentPage).toBe("invoices");
    expect(shell.props.authorizedPages).toEqual(["home", "invoices"]);
    expect(mocks.navigation).toHaveBeenCalledWith(await mocks.authorization.mock.results[0].value);
    const route = child(shell);
    expect(mocks.workspace).toHaveBeenCalledWith("viewer");
    expect(route.props).toMatchObject({ identity: { userId: "viewer", workspaceId },
      mode: "list", invoiceListMode: "invoices", canCreate: true, canConvert: true, allowedKinds: ["customer", "job"] });
    await expect(renderInvoicePage("list", { workspace: invoiceId })).rejects.toThrow("not-found");
  });
  it("permits existing Drafts and recovery without creation access", async () => {
    mocks.authorize.mockReturnValue({ allowed: false });
    const route = child(await renderInvoicePage("detail", {}, invoiceId));
    expect(route.props).toMatchObject({ mode: "detail", invoiceId, canCreate: false, canConvert: false, allowedKinds: [] });
    expect(child(await renderInvoicePage("new", {})).props.allowedKinds).toEqual([]);
    expect(child(await renderInvoicePage("review", {}, invoiceId)).props).toMatchObject({ mode: "review", invoiceId });
  });
  it("hides conversion when estimate read access is unavailable", async () => {
    mocks.scope.mockImplementation((_context, permission) => permission === "estimates.read"
      ? { allowed: false } : { allowed: true, scope: "workspace" });
    expect(child(await renderInvoicePage("new", {})).props).toMatchObject({ canCreate: true, canConvert: false });
  });
  it("rejects disabled invoice read, invalid IDs and unauthenticated access", async () => {
    mocks.scope.mockReturnValue({ allowed: false });
    await expect(renderInvoicePage("list", {})).rejects.toThrow("not-found");
    await expect(renderInvoicePage("detail", {}, "invalid")).rejects.toThrow("not-found");
    await expect(renderInvoicePage("review", {}, "invalid")).rejects.toThrow("not-found");
    mocks.session.mockResolvedValue(null);
    await expect(renderInvoicePage("list", {})).rejects.toThrow("redirect:/login");
  });
  it.each([
    [invoicePaperDraftFixture, `/invoices/${invoiceId}?workspace=${workspaceId}`],
    [invoicePaperIssuedFixture, `/invoices/${invoiceId}/review?workspace=${workspaceId}`],
  ])("composes saved preview paper with print-only chrome and the matching return link", async (source, backHref) => {
    mocks.preview.mockResolvedValue({ invoiceId, source });
    const shell = await renderInvoicePage("preview", { workspace: workspaceId }, invoiceId);
    expect(shell.props).toMatchObject({ printChromeHidden: true, assistantAvailable: false, chatEnabled: false });
    const preview = shell.props.children;
    if (!isValidElement<{ source: InvoicePaperSource; backHref: string }>(preview)) throw new Error("Expected invoice preview.");
    expect(preview.props).toEqual({ source, backHref });
    expect(mocks.preview).toHaveBeenCalledWith(undefined, { userId: "viewer", workspaceId }, ["invoices.read"], { workspaceId, invoiceId });
    expect(mocks.chat).not.toHaveBeenCalled();
  });
  it("rejects invalid preview routes, revoked access and signed-out visitors without a detail fallback", async () => {
    await expect(renderInvoicePage("preview", {}, "invalid")).rejects.toThrow("not-found");
    await expect(renderInvoicePage("preview", { workspace: invoiceId }, invoiceId)).rejects.toThrow("not-found");
    expect(mocks.preview).not.toHaveBeenCalled();
    mocks.preview.mockRejectedValue(new AuthorizationAccessError());
    await expect(renderInvoicePage("preview", {}, invoiceId)).rejects.toThrow("not-found");
    mocks.session.mockResolvedValue(null);
    await expect(renderInvoicePage("preview", {}, invoiceId)).rejects.toThrow("redirect:/login");
  });
});
