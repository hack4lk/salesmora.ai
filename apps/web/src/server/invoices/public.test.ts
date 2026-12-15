import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicInvoiceReadSchema, type PublicInvoiceRead } from "@salesmora/contracts";
import { publicInvoiceFixture } from "../../features/invoices/public-invoice-view/public-invoice-view.data";

vi.mock("server-only", () => ({}));
vi.mock("../auth/session", () => ({ getSession: vi.fn() }));
const mocks = vi.hoisted(() => ({ read: vi.fn(), logo: vi.fn(), storage: vi.fn(), db: vi.fn() }));
vi.mock("@salesmora/data", () => ({
  createStorageAdapter: mocks.storage,
  isFeatureFlagEnabled: vi.fn(),
  readPublicInvoice: mocks.read,
  readPublicInvoiceLogo: mocks.logo,
}));
vi.mock("../workspaces/store", () => ({ database: mocks.db }));

import { publicInvoiceHeaders, publicInvoiceLogo, publicInvoiceSource } from "./public";

const ready: PublicInvoiceRead = publicInvoiceReadSchema.parse({
  state: "ready",
  paymentStatus: "unpaid",
  invoiceId: "00000000-0000-4000-8000-000000000001",
  snapshotHash: "a".repeat(64),
  customerResponse: { status: "awaiting", respondedAt: null, reason: "" },
  paper: {
    number: publicInvoiceFixture.paper.number,
    content: {
      ...publicInvoiceFixture.paper.content,
      business: { ...publicInvoiceFixture.paper.content.business, logoPath: null },
    },
    amounts: publicInvoiceFixture.paper.amounts,
  },
});

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_URL", "http://127.0.0.1:3000");
  vi.stubEnv("INVOICE_SHARING_ENABLED", "false");
  vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("public invoice boundary", () => {
  it("reads only through the server-owned requester bucket and generic feature flag", async () => {
    mocks.read.mockResolvedValue({ state: "ready", value: ready });
    expect(await publicInvoiceSource("fictional-token")).toEqual({ source: ready, status: 200 });
    expect(mocks.read).toHaveBeenCalledWith(
      undefined,
      "fictional-token",
      "invoice-public-local",
      expect.any(Function),
    );
  });

  it.each([
    ["not-found", 404, "unavailable"],
    ["rate-limited", 429, "error"],
    ["unavailable", 503, "unavailable"],
  ] as const)("maps %s without exposing invoice data", async (state, status, sourceState) => {
    mocks.read.mockResolvedValue({ state });
    expect(await publicInvoiceSource("fictional-token")).toEqual({
      source: { state: sourceState },
      status,
    });
  });

  it.each(["staging", "production"])("keeps nonlocal links disabled unless explicitly enabled in %s", async environment => {
    vi.stubEnv("BETTER_AUTH_URL", "https://staging.example.test");
    mocks.read.mockResolvedValue({ state: "not-found" });
    expect(await publicInvoiceSource("fictional-token")).toEqual({
      source: { state: "unavailable" },
      status: 503,
    });
    expect(mocks.read).not.toHaveBeenCalled();

    vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", environment);
    vi.stubEnv("INVOICE_SHARING_ENABLED", "true");
    expect(await publicInvoiceSource("fictional-token")).toEqual({
      source: { state: "unavailable" },
      status: 404,
    });
    expect(mocks.read).toHaveBeenCalledOnce();
  });

  it("does not log token-bearing inputs or raw service errors", async () => {
    mocks.read.mockRejectedValue(new Error("TOKEN_AND_CUSTOMER_DETAILS"));
    expect(await publicInvoiceSource("TOKEN_AND_CUSTOMER_DETAILS")).toEqual({
      source: { state: "error" },
      status: 500,
    });
    expect(console.error).toHaveBeenCalledWith("Public invoice read failed.");
    expect(console.error).not.toHaveBeenCalledWith(expect.stringContaining("TOKEN_AND_CUSTOMER_DETAILS"));
  });

  it("applies privacy and cache headers to public responses", () => {
    expect(publicInvoiceHeaders).toMatchObject({
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Content-Type-Options": "nosniff",
    });
  });

  it("keeps logo failures generic", async () => {
    mocks.logo.mockRejectedValue(new Error("TOKEN_AND_CUSTOMER_DETAILS"));
    expect(await publicInvoiceLogo("TOKEN_AND_CUSTOMER_DETAILS")).toEqual({
      state: "error",
      status: 500,
    });
    expect(console.error).toHaveBeenLastCalledWith("Public invoice logo read failed.");
  });
});
