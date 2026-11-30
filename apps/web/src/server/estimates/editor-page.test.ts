import { beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  seed: vi.fn(), customer: vi.fn(), availability: vi.fn(), redirect: vi.fn((href: string) => { throw new Error(`redirect:${href}`); }),
  notFound: vi.fn(() => { throw new Error("not-found"); }),
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@salesmora/domain", () => ({ resolveAuthorizedCollectionScope: vi.fn(() => ({ allowed: true, scope: "workspace" })) }));
vi.mock("@salesmora/data", () => ({
  AuthorizationAccessError: class AuthorizationAccessError extends Error {},
  EstimateDraftConflictError: class EstimateDraftConflictError extends Error {},
  estimateCreationAvailability: mocks.availability, readEstimateCreationSeed: mocks.seed, readCustomer: mocks.customer,
}));
vi.mock("../auth/auth", () => ({ auth: {} }));
vi.mock("../auth/session", () => ({ getSession: vi.fn(async () => ({ user: { id: "viewer", name: "Viewer", email: "viewer@example.test" } })) }));
vi.mock("../authorization/permissions", () => ({
  enabledPermissions: [], workspaceAuthorization: vi.fn(async () => ({ membership: { role: "owner" } })),
  workspaceCapabilities: vi.fn(() => ({ readEstimates: true, readCustomers: true, readLeads: true, readJobs: true })),
  workspaceNavigationPages: vi.fn(() => []),
}));
vi.mock("../workspaces/store", () => ({
  database: vi.fn(), findWorkspace: vi.fn(async () => ({ id: workspaceId, businessName: "Fixture" })),
}));
vi.mock("../chat/config", () => ({ workspaceChatAvailable: vi.fn(async () => false) }));
vi.mock("./sharing", () => ({ staffEstimatePaper: vi.fn() }));
vi.mock("../../features/workspace/workspace-shell/workspace-shell", () => ({ WorkspaceShell: () => null }));
vi.mock("../../features/documents/document-intake-page/estimate-intake-route", () => ({ EstimateIntakeRoute: () => null }));
vi.mock("../../features/estimates/estimate-editor-page/estimate-editor-route", () => ({ EstimateEditorRoute: () => null }));
vi.mock("../../features/estimates/estimate-draft-preview-page/estimate-draft-preview-page", () => ({ EstimateDraftPreviewPage: () => null }));
vi.mock("../../features/estimates/estimate-draft-preview-page/estimate-draft-preview-page.preview", () => ({ estimateDraftPaperSource: vi.fn() }));
vi.mock("../../features/assistant/estimate-result/estimate-draft-editor", () => ({ EstimateDraftProposalEditor: () => null }));

import { AuthorizationAccessError } from "@salesmora/data";
import { renderNewEstimatePage } from "./editor-page";

const workspaceId = "00000000-0000-4000-8000-000000000101";
const customerId = "00000000-0000-4000-8000-000000000102";
const jobId = "00000000-0000-4000-8000-000000000103";

function child(element: ReactElement) {
  if (!isValidElement<{ children: ReactElement }>(element)) throw new Error("Expected workspace shell.");
  return element.props.children;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.availability.mockResolvedValue({ workspace: true, assignedJob: true });
  mocks.seed.mockResolvedValue({ estimate: null });
  mocks.customer.mockResolvedValue({ customer: { id: customerId, name: "Jordan", email: "", location: "", archived: false } });
});

describe("estimate intake page integration", () => {
  it("preserves customer profile context without bypassing the intake question", async () => {
    const result = child(await renderNewEstimatePage({ workspace: workspaceId, customerId }));
    expect(result.props).toMatchObject({ customer: { id: customerId }, allowedKinds: ["customer", "job", "lead"] });
    expect(mocks.seed).not.toHaveBeenCalled();
  });
  it("opens a direct customer editor only for an explicitly selected customer", async () => {
    await renderNewEstimatePage({ workspace: workspaceId, customerId, parentType: "customer" });
    expect(mocks.seed).toHaveBeenCalledWith(undefined, { userId: "viewer", workspaceId }, [], "customer", customerId, customerId);
  });
  it("passes selected customer context for Jobs and retains legacy contextual Job routes", async () => {
    await renderNewEstimatePage({ workspace: workspaceId, jobId, customerId });
    expect(mocks.seed).toHaveBeenLastCalledWith(undefined, { userId: "viewer", workspaceId }, [], "job", jobId, customerId);
    await renderNewEstimatePage({ workspace: workspaceId, jobId });
    expect(mocks.seed).toHaveBeenLastCalledWith(undefined, { userId: "viewer", workspaceId }, [], "job", jobId, undefined);
  });
  it("requires reselection when a selected customer relationship is unavailable", async () => {
    mocks.seed.mockRejectedValue(new AuthorizationAccessError());
    await expect(renderNewEstimatePage({ workspace: workspaceId, jobId, customerId }))
      .rejects.toThrow(`redirect:/estimates/new?workspace=${workspaceId}&intakeError=1`);
  });
  it("rejects ambiguous parent parameters", async () => {
    await expect(renderNewEstimatePage({ workspace: workspaceId, jobId, customerId, parentType: "customer" }))
      .rejects.toThrow("not-found");
    expect(mocks.seed).not.toHaveBeenCalled();
  });
});
