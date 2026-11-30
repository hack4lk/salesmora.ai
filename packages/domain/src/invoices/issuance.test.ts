import { describe, expect, it } from "vitest";
import {
  invoiceIssuanceContentSchema, invoiceIssuedSnapshotSchema,
  type InvoiceIssuanceContent,
} from "@salesmora/contracts";
import { invoiceIssuanceAmounts, invoiceIssuanceIssues, validInvoiceIssuedSnapshot } from "./issuance";

const content: InvoiceIssuanceContent = {
  name: "Repair", business: {
    name: "Example", address: "123 Main St", phone: "555-0100",
    email: "office@example.com", licenseLine: "", logoPath: null, requireServiceAddress: false,
  },
  recipientName: "Customer", recipientEmail: "", serviceAddress: "", issueDate: "2026-11-27",
  dueDate: "2026-11-27", preparedBy: "", scope: "", message: "", paymentTerms: "", termsNote: "",
  items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false, unit: "" }],
  discount: { type: "none" }, taxRate: "0",
};

describe("invoice issuance paper", () => {
  it("allows an optional customer email and a zero total without recording a deposit", () => {
    const zero = { ...content, discount: { type: "percent" as const, value: "100" } };
    expect(invoiceIssuanceIssues(zero)).toEqual([]);
    expect(invoiceIssuanceAmounts(zero)).toEqual({
      lineAmountsCents: [10000], subtotalCents: 10000, discountCents: 10000, taxCents: 0, totalCents: 0,
    });
  });

  it("rejects incomplete business, recipient, address, dates and items", () => {
    const invalid = {
      ...content, business: { ...content.business, email: "", requireServiceAddress: true },
      recipientName: "", recipientEmail: "bad", dueDate: "2026-11-26", items: [],
    };
    expect(invoiceIssuanceIssues(invalid)).toHaveLength(6);
    expect(invoiceIssuanceContentSchema.safeParse({ ...content, dueDate: "" }).success).toBe(false);
  });

  it("rejects extra private fields and inconsistent issued amounts", () => {
    const amounts = invoiceIssuanceAmounts(content);
    const snapshot = { formatVersion: 1, content: { ...content, number: "INV-0001" }, amounts };
    expect(validInvoiceIssuedSnapshot(snapshot)).not.toBeNull();
    expect(validInvoiceIssuedSnapshot({ ...snapshot, amounts: { ...amounts, totalCents: 1 } })).toBeNull();
    expect(validInvoiceIssuedSnapshot({ ...snapshot, content: { ...snapshot.content, number: " " } })).toBeNull();
    expect(invoiceIssuedSnapshotSchema.safeParse({
      ...snapshot, content: { ...snapshot.content, internalNotes: "private" },
    }).success).toBe(false);
  });
});
