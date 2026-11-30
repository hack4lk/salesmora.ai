import { describe, expect, it } from "vitest";
import {
  invoiceVoidChatBindingSchema, invoiceVoidChatDecisionSchema, invoiceVoidChatProposeSchema,
  invoiceVoidChatTicketSchema, invoiceVoidChatViewSchema,
} from "./invoice-void-chat";

const id = "10000000-0000-4000-8000-000000000001";
const ticket = {
  id, invoiceId: id, actionType: "invoice.void", inputHash: "a".repeat(64),
  authorizationVersion: "b".repeat(64), snapshotHash: "c".repeat(64),
  createdAt: "2026-11-28T15:00:00.000Z", expiresAt: "2026-11-28T15:15:00.000Z", state: "pending",
};
const invoice = {
  workspaceId: id, invoiceId: id, snapshotHash: ticket.snapshotHash, status: "unpaid",
  invoiceNumber: "INV-0001", invoiceName: "Repair", customerName: "Customer",
  issueDate: "2026-11-28", totalCents: 1000, canVoid: true,
};
describe("invoice void assistant contracts", () => {
  it("accepts only exact references and bounded nonblank user reasons", () => {
    const request = (invoiceRef: unknown, reason: unknown) => ({ request: { operation: "void", invoiceRef, reason } });
    expect(invoiceVoidChatProposeSchema.safeParse(request(null, null)).success).toBe(true);
    expect(invoiceVoidChatProposeSchema.safeParse(request("INV-0001", "Issued in error")).success).toBe(true);
    for (const ref of ["latest invoice", "INV-1", "INV-0000", ""]) {
      expect(invoiceVoidChatProposeSchema.safeParse(request(ref, null)).success).toBe(false);
    }
    for (const reason of ["", "  ", "x".repeat(1001)]) {
      expect(invoiceVoidChatProposeSchema.safeParse(request(id, reason)).success).toBe(false);
    }
    expect(invoiceVoidChatProposeSchema.safeParse({ request: { ...request(id, null).request, confirm: true } }).success).toBe(false);
  });
  it("binds browser decisions to compact immutable metadata and an expiring ticket", () => {
    const binding = { id, invoiceId: id, actionType: ticket.actionType, inputHash: ticket.inputHash,
      authorizationVersion: ticket.authorizationVersion, snapshotHash: ticket.snapshotHash };
    expect(invoiceVoidChatDecisionSchema.safeParse({ workspaceId: id, request: binding, decision: "confirm" }).success).toBe(true);
    expect(invoiceVoidChatDecisionSchema.safeParse({ workspaceId: id, request: binding, decision: "yes" }).success).toBe(false);
    expect(invoiceVoidChatBindingSchema.safeParse({ ...binding, reason: "changed" }).success).toBe(false);
    expect(invoiceVoidChatTicketSchema.safeParse({ ...ticket, expiresAt: "2026-11-28T15:15:00.001Z" }).success).toBe(false);
  });
  it("requires a matching invoice, snapshot and receipt state", () => {
    const view = { ticket, invoice, reason: "Issued in error", receipt: null };
    expect(invoiceVoidChatViewSchema.safeParse(view).success).toBe(true);
    expect(invoiceVoidChatViewSchema.safeParse({ ...view, invoice: { ...invoice, snapshotHash: "d".repeat(64) } }).success).toBe(false);
    expect(invoiceVoidChatViewSchema.safeParse({ ...view, ticket: { ...ticket, state: "confirmed" } }).success).toBe(false);
    expect(invoiceVoidChatViewSchema.safeParse({ ...view, ticket: { ...ticket, state: "confirmed" },
      receipt: { invoiceId: id, state: "void" } }).success).toBe(true);
  });
});
