import { beforeEach, describe, expect, it, vi } from "vitest";
import { permissionIds, type AuthorizationContext, type WorkspaceRole } from "@salesmora/contracts";
import { authorize, createDefaultWorkspacePolicy } from "@salesmora/domain";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ defaultWorkspace: vi.fn() }));
vi.mock("../workspaces/store", () => ({ database: vi.fn(), findWorkspaceRecord: mocks.defaultWorkspace }));

import { enabledPermissions, workspaceNavigationPages } from "./permissions";

function context(role: WorkspaceRole = "owner"): AuthorizationContext {
  const userId = role === "owner" ? "owner" : role;
  return {
    userId, workspaceId: "workspace-a", ownerUserId: "owner",
    membership: { userId, workspaceId: "workspace-a", role },
    policy: createDefaultWorkspacePolicy("workspace-a"),
    enabledPermissions: [...permissionIds],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.defaultWorkspace.mockResolvedValue({ id: "workspace-a", suspendedAt: null });
});

it.each(["owner", "admin", "office", "field"] as const)("shows personal AI connections to %s", async role => {
  expect(await workspaceNavigationPages(context(role))).toContain("ai-connections");
});

describe("invoice navigation authorization", () => {
  it("shows invoices only for an authorized default workspace", async () => {
    expect(await workspaceNavigationPages(context())).toContain("invoices");
    expect(mocks.defaultWorkspace).toHaveBeenCalledWith("owner");
    mocks.defaultWorkspace.mockResolvedValue({ id: "workspace-b", suspendedAt: null });
    expect(await workspaceNavigationPages(context())).not.toContain("invoices");
    mocks.defaultWorkspace.mockResolvedValue({ id: "workspace-a", suspendedAt: new Date() });
    expect(await workspaceNavigationPages(context())).not.toContain("invoices");
    mocks.defaultWorkspace.mockResolvedValue(undefined);
    expect(await workspaceNavigationPages(context())).not.toContain("invoices");
  });

  it("does not show disabled or unauthorized invoice access", async () => {
    expect(enabledPermissions).not.toContain("invoices.read");
    expect(enabledPermissions).not.toContain("invoices.issue");
    expect(enabledPermissions).not.toContain("invoices.export");
    const disabled = context();
    disabled.enabledPermissions = disabled.enabledPermissions.filter(id => id !== "invoices.read");
    expect(await workspaceNavigationPages(disabled)).not.toContain("invoices");
    expect(await workspaceNavigationPages(context("office"))).not.toContain("invoices");
    expect(await workspaceNavigationPages(context("field"))).not.toContain("invoices");
    expect(mocks.defaultWorkspace).not.toHaveBeenCalled();
    const office = context("office");
    office.policy.grants.push({ role: "office", permission: "invoices.read", scope: "workspace" });
    expect(await workspaceNavigationPages(office)).toContain("invoices");
  });

  it("propagates default-workspace lookup failures", async () => {
    mocks.defaultWorkspace.mockRejectedValue(new Error("Workspace lookup failed"));
    await expect(workspaceNavigationPages(context())).rejects.toThrow("Workspace lookup failed");
  });
});

describe("local invoice activation", () => {
  it.each([
    { environment: "development", enabled: "true", origin: "http://127.0.0.1:3000", allowed: true },
    { environment: "development", enabled: "false", origin: "http://127.0.0.1:3000", allowed: false },
    { environment: "production", enabled: "true", origin: "http://127.0.0.1:3000", allowed: false },
    { environment: "development", enabled: "true", origin: "https://app.example.test", allowed: false },
    { environment: "development", enabled: "true", origin: "http://127.0.0.1:3000/path", allowed: false },
    { environment: "development", enabled: "true", origin: "invalid", allowed: false },
  ])("restricts activation to an explicit local development opt-in: $environment $enabled $origin", async ({ environment, enabled, origin, allowed }) => {
    vi.stubEnv("NODE_ENV", environment);
    vi.stubEnv("INVOICE_APP_ENABLED", enabled);
    vi.stubEnv("BETTER_AUTH_URL", origin);
    vi.resetModules();
    try {
      const { enabledPermissions: enabledForEnvironment, workspaceNavigationPages: navigation } =
        await import("./permissions");
      for (const permission of ["invoices.read", "invoices.create", "invoices.update", "invoices.issue",
        "invoices.send", "invoices.paymentRecord", "invoices.void", "invoices.decide", "invoices.export"] as const) {
        expect(enabledForEnvironment.includes(permission)).toBe(allowed);
      }
      const owner = context();
      owner.enabledPermissions = [...enabledForEnvironment];
      expect((await navigation(owner)).includes("invoices")).toBe(allowed);
      const office = context("office");
      office.enabledPermissions = [...enabledForEnvironment];
      expect(await navigation(office)).not.toContain("invoices");
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  describe("deployed invoice and report activation", () => {
    it.each([
      { deployment: "staging", origin: "https://stage.example.test", invoice: "true", reports: "true", invoiceAllowed: true, reportsAllowed: true },
      { deployment: "staging", origin: "https://stage.example.test", invoice: "true", reports: "false", invoiceAllowed: true, reportsAllowed: false },
      { deployment: "staging", origin: "https://stage.example.test", invoice: "false", reports: "true", invoiceAllowed: false, reportsAllowed: true },
      { deployment: "staging", origin: "https://stage.example.test", invoice: "", reports: "", invoiceAllowed: false, reportsAllowed: false },
      { deployment: "production", origin: "https://salesmora.example.test", invoice: "true", reports: "true", invoiceAllowed: true, reportsAllowed: true },
      { deployment: "production", origin: "https://salesmora.example.test", invoice: "false", reports: "true", invoiceAllowed: false, reportsAllowed: true },
      { deployment: "production", origin: "https://salesmora.example.test", invoice: "true", reports: "false", invoiceAllowed: true, reportsAllowed: false },
      { deployment: "production", origin: "https://salesmora.example.test", invoice: "true", reports: "", invoiceAllowed: true, reportsAllowed: false },
      ...["", "preview"].map(deployment => ({
        deployment, origin: "https://stage.example.test", invoice: "true", reports: "true", invoiceAllowed: false, reportsAllowed: false,
      })),
      ...["staging", "production"].flatMap(deployment =>
        ["http://stage.example.test", "https://127.0.0.1", "https://user:pass@stage.example.test",
          "https://stage.example.test/path", "https://stage.example.test?flag=true", "https://stage.example.test/#fragment", "invalid"].map(origin => ({
          deployment, origin, invoice: "true", reports: "true", invoiceAllowed: false, reportsAllowed: false,
        }))),
    ])("enforces independent deployment opt-ins: $deployment $origin $invoice $reports", async ({
      deployment, origin, invoice, reports, invoiceAllowed, reportsAllowed,
    }) => {
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", deployment);
      vi.stubEnv("BETTER_AUTH_URL", origin);
      vi.stubEnv("INVOICE_APP_ENABLED", invoice);
      vi.stubEnv("REPORTS_APP_ENABLED", reports);
      vi.resetModules();
      try {
        const { enabledPermissions: enabledForEnvironment, workspaceNavigationPages: navigation } = await import("./permissions");
        for (const permission of ["invoices.read", "invoices.create", "invoices.update", "invoices.issue",
          "invoices.send", "invoices.paymentRecord", "invoices.void", "invoices.decide", "invoices.export"] as const) {
          expect(enabledForEnvironment.includes(permission)).toBe(invoiceAllowed);
        }
        for (const permission of ["reports.read", "reports.export", "reports.financial.read", "jobs.export"] as const) {
          expect(enabledForEnvironment.includes(permission)).toBe(reportsAllowed);
        }
        const owner = context();
        owner.enabledPermissions = [...enabledForEnvironment];
        expect((await navigation(owner)).includes("invoices")).toBe(invoiceAllowed);
        expect((await navigation(owner)).includes("reports")).toBe(reportsAllowed);
        const field = context("field");
        field.enabledPermissions = [...enabledForEnvironment];
        expect(await navigation(field)).not.toContain("invoices");
        expect((await navigation(field)).includes("reports")).toBe(reportsAllowed);
        expect(authorize(field, { permission: "reports.financial.read" }).allowed).toBe(false);
        const denied = context();
        denied.enabledPermissions = [];
        expect(await navigation(denied)).not.toContain("reports");
      } finally {
        vi.unstubAllEnvs();
        vi.resetModules();
      }
    });
  });
});

describe("integrations navigation authorization", () => {
  it("requires the workspace integration read grant independently of Settings", async () => {
    expect(enabledPermissions).toContain("integrations.read");
    expect(enabledPermissions).toContain("integrations.manage");
    expect(await workspaceNavigationPages(context())).toContain("integrations");
    const office = context("office");
    expect(await workspaceNavigationPages(office)).not.toContain("integrations");
    office.policy.grants.push({ role: "office", permission: "integrations.read", scope: "enabled" });
    const pages = await workspaceNavigationPages(office);
    expect(pages).toContain("integrations");
    expect(pages).not.toContain("settings");
  });
});
