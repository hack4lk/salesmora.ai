import { describe, expect, it } from "vitest";
import {
  invoicePaymentMutationSchema,
  invoicePaymentReadSchema,
} from "./invoice-payment";

const identity = {
  workspaceId: "00000000-0000-4000-8000-000000000001",
  invoiceId: "00000000-0000-4000-8000-000000000002",
  expectedSnapshotHash: "a".repeat(64),
};

describe("invoice payment contracts", () => {
  it("derives payment amounts on the server instead of accepting a client amount", () => {
    expect(invoicePaymentMutationSchema.safeParse({
      ...identity,
      action: "record",
      paymentDate: "2026-11-27",
      amountCents: 100,
    }).success).toBe(false);
    expect(invoicePaymentMutationSchema.parse({
      ...identity,
      action: "record",
      paymentDate: "2026-11-27",
    })).toMatchObject({ action: "record", paymentDate: "2026-11-27" });
  });

  it("requires a non-empty reversal reason and trims valid reasons", () => {
    expect(invoicePaymentMutationSchema.safeParse({
      ...identity,
      action: "reverse",
      expectedPaymentId: "00000000-0000-4000-8000-000000000003",
      reason: "   ",
    }).success).toBe(false);
    expect(invoicePaymentMutationSchema.parse({
      ...identity,
      action: "reverse",
      expectedPaymentId: "00000000-0000-4000-8000-000000000003",
      reason: "  entered twice  ",
    })).toMatchObject({ reason: "entered twice" });
  });

  it("rejects paid states without an active payment and supports the maximum issued total", () => {
    const read = {
      workspaceId: identity.workspaceId,
      invoiceId: identity.invoiceId,
      snapshotHash: "a".repeat(64),
      status: "paid",
      invoiceNumber: "INV-0001",
      customerName: "Example customer",
      issueDate: "2026-11-01",
      dueDate: "2026-11-30",
      totalCents: 100_000_000_000,
      defaultPaymentDate: "2026-11-27",
      currentPaymentId: null,
      paymentDate: null,
      recordedBy: null,
      history: [],
      canManagePayments: true,
    };
    expect(invoicePaymentReadSchema.safeParse(read).success).toBe(false);
    expect(invoicePaymentReadSchema.safeParse({
      ...read,
      status: "unpaid",
      totalCents: 100_000_000_000,
    }).success).toBe(true);
    expect(invoicePaymentReadSchema.safeParse({
      ...read,
      status: "unpaid",
      totalCents: 100_000_000_000,
      paymentDate: "2026-11-27",
    }).success).toBe(false);
  });
});
