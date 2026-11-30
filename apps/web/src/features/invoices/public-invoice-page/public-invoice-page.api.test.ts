import { afterEach, describe, expect, it, vi } from "vitest";
import { publicInvoiceFixture } from "../public-invoice-view/public-invoice-view.data";
import { loadPublicInvoice } from "./public-invoice-page.api";

const token = "a".repeat(43);
const customerResponse = { status: "awaiting", respondedAt: null, reason: "" };
const invoiceId = "00000000-0000-4000-8000-000000000148", snapshotHash = "a".repeat(64);

afterEach(() => vi.unstubAllGlobals());

describe("public invoice loader", () => {
  it("maps revoked or missing links to the generic unavailable state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ state: "unavailable" }, { status: 404 }),
    ));
    await expect(loadPublicInvoice(token, new AbortController().signal))
      .resolves.toEqual({ state: "unavailable" });
  });

  it("maps rate limits to the generic retryable error state", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ state: "error" }, { status: 429 }),
    ));
    await expect(loadPublicInvoice(token, new AbortController().signal))
      .resolves.toEqual({ state: "error" });
  });

  it("validates the public contract and adapts the frozen paper for the shared view", async () => {
    const responsePaper = {
      number: publicInvoiceFixture.paper.number,
      content: {
        ...publicInvoiceFixture.paper.content,
        business: {
          ...publicInvoiceFixture.paper.content.business,
          logoPath: `/api/public/invoices/${token}/logo`,
        },
      },
      amounts: publicInvoiceFixture.paper.amounts,
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      state: "ready",
      paymentStatus: publicInvoiceFixture.paymentStatus,
      invoiceId, snapshotHash, customerResponse,
      paper: responsePaper,
    })));
    await expect(loadPublicInvoice(token, new AbortController().signal)).resolves.toEqual({
      ...publicInvoiceFixture,
      invoiceId, snapshotHash, customerResponse,
      paper: { ...responsePaper, state: "issued" },
    });
  });
});
