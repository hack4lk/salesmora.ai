import { describe, expect, it } from "vitest";
import type { InvoiceDraftValues } from "@salesmora/contracts";
import { reviewInvoiceDraftAmounts } from "./draft";

const values: InvoiceDraftValues = {
  details: { name: "Repair", recipientName: "", recipientEmail: "", serviceAddress: "", ownerId: "" },
  items: [],
  totals: { discount: { type: "none" }, taxRate: "0" },
  terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
  scope: "", internalNotes: "",
};
const item = { description: "Repair", quantity: "1.005", unitPrice: "1.00", taxable: true, included: false };

describe("invoice Draft amounts", () => {
  it("allows no items but still rejects invalid tax or discount values", () => {
    expect(reviewInvoiceDraftAmounts(values).valid).toBe(true);
    expect(reviewInvoiceDraftAmounts({ ...values, totals: { ...values.totals, taxRate: "100.001" } }).valid).toBe(false);
    expect(reviewInvoiceDraftAmounts({ ...values, totals: { ...values.totals, discount: { type: "percent", value: "101" } } }).valid).toBe(false);
  });

  it("uses estimate rounding and rejects invalid lines or excessive discounts", () => {
    const withItem = { ...values, items: [item] };
    expect(reviewInvoiceDraftAmounts(withItem)).toMatchObject({ valid: true, calculation: { totalCents: 101 } });
    expect(reviewInvoiceDraftAmounts({ ...withItem, items: [{ ...item, quantity: "1.0001" }] }).valid).toBe(false);
    expect(reviewInvoiceDraftAmounts({ ...withItem, totals: { ...values.totals, discount: { type: "amount", value: "1.02" } } }).valid).toBe(false);
  });
});
