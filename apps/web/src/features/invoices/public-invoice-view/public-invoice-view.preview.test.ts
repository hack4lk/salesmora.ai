import { describe, expect, it } from "vitest";
import {
  invoicePaperIssuedFixture, invoicePaperFixture,
} from "../invoice-paper/invoice-paper.data";
import { publicInvoiceFixture, publicInvoiceZeroTotalFixture } from "./public-invoice-view.data";
import { reviewPublicInvoice } from "./public-invoice-view.preview";

describe("reviewPublicInvoice", () => {
  it("preserves valid issued invoice payment states", () => {
    expect(reviewPublicInvoice(publicInvoiceFixture)).toEqual(publicInvoiceFixture);
    expect(reviewPublicInvoice({
      ...publicInvoiceFixture,
      paymentStatus: "overdue",
    })).toMatchObject({ state: "ready", paymentStatus: "overdue" });
    expect(reviewPublicInvoice({
      ...publicInvoiceFixture,
      paymentStatus: "paid",
    })).toMatchObject({ state: "ready", paymentStatus: "paid" });
  });

  it("requires a zero-total invoice to have no-payment-required status", () => {
    expect(reviewPublicInvoice(publicInvoiceZeroTotalFixture)).toEqual(publicInvoiceZeroTotalFixture);
    expect(reviewPublicInvoice({
      ...publicInvoiceZeroTotalFixture,
      paymentStatus: "unpaid",
    })).toEqual({ state: "unavailable" });
  });

  it("does not accept a no-payment-required status for a positive total", () => {
    expect(reviewPublicInvoice({
      ...publicInvoiceFixture,
      paymentStatus: "no-payment-required",
    })).toEqual({ state: "unavailable" });
  });

  it("withholds an invalid issued snapshot", () => {
    expect(reviewPublicInvoice({
      ...publicInvoiceFixture,
      paper: {
        ...invoicePaperIssuedFixture,
        content: { ...invoicePaperFixture, dueDate: "not-a-date" },
      },
    })).toEqual({ state: "unavailable" });
    expect(reviewPublicInvoice({
      ...publicInvoiceFixture,
      paper: {
        ...publicInvoiceFixture.paper,
        content: { ...publicInvoiceFixture.paper.content, dueDate: "" },
      },
    })).toEqual({ state: "unavailable" });
  });
});
