import { describe, expect, it } from "vitest";
import { invoiceActionChatProposeSchema, invoiceActionChatToolParameters, invoicePaymentChatDecisionSchema, invoicePaymentChatViewSchema } from "./invoice-payment-chat";

const id = "00000000-0000-4000-8000-000000000001";
const hash = "a".repeat(64);
const ticket = {
  id, invoiceId: id, actionType: "invoice.payment.record", inputHash: hash, authorizationVersion: hash, snapshotHash: hash,
  createdAt: "2026-11-28T15:00:00.000Z", expiresAt: "2026-11-28T15:15:00.000Z", state: "pending",
};
const invoice = {
  workspaceId: id, invoiceId: id, snapshotHash: hash, status: "unpaid", invoiceNumber: "INV-0001",
  customerName: "Customer", issueDate: "2026-11-28", dueDate: "2026-12-28", totalCents: 10000,
  defaultPaymentDate: "2026-11-28", currentPaymentId: null, paymentDate: null, recordedBy: null,
  history: [], canManagePayments: true,
};
describe("invoice payment proposal contracts", () => {
  it("accepts only explicit supported actions and bounded date and amount inputs", () => {
    expect(invoiceActionChatProposeSchema.safeParse({ request: {
      operation: "record", invoiceRef: null, paymentDate: "2026-11-28", amount: "$100.00",
    } }).success).toBe(true);
    expect(invoiceActionChatProposeSchema.safeParse({ request: {
      operation: "record", invoiceRef: null, paymentDate: "tomorrow", amount: "$100.00",
    } }).success).toBe(false);
    expect(invoiceActionChatProposeSchema.safeParse({ request: {
      operation: "reverse", invoiceRef: null, reason: null, confirm: true,
    } }).success).toBe(false);
  });
  it("uses provider-compatible unions in the strict tool schema", () => {
    const schema = JSON.stringify(invoiceActionChatToolParameters);
    expect(schema).not.toContain('"oneOf"');
    expect(schema).toContain('"anyOf"');
  });
  it("binds the reviewed invoice and requires a matching terminal receipt", () => {
    const view = { ticket, invoice, paymentDate: "2026-11-28", amount: "$100.00", reason: null, receipt: null };
    expect(invoicePaymentChatViewSchema.safeParse(view).success).toBe(true);
    expect(invoicePaymentChatViewSchema.safeParse({ ...view, ticket: { ...ticket, state: "confirmed" } }).success).toBe(false);
    expect(invoicePaymentChatViewSchema.safeParse({ ...view, invoice: { ...invoice, snapshotHash: "b".repeat(64) } }).success).toBe(false);
    expect(invoicePaymentChatDecisionSchema.safeParse({ workspaceId: id, request: { ...ticket, paymentDate: "2026-11-28" }, decision: "confirm" }).success).toBe(false);
  });
});
