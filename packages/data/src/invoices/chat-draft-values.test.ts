import { describe, expect, it } from "vitest";
import type { InvoiceDraftChatInput, InvoiceDraftValues } from "@salesmora/contracts";
import { invoiceChatDraftValues } from "./chat-draft-values";

const baseline: InvoiceDraftValues = {
  details: { name: "Roof", recipientName: "", recipientEmail: "", serviceAddress: "", ownerId: "" },
  items: [{ description: "Repair", quantity: "1", unitPrice: "100.00", taxable: false, included: false }],
  totals: { discount: { type: "none" }, taxRate: "0" },
  terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
  scope: "", internalNotes: "", paymentLink: "",
};
const changes: InvoiceDraftChatInput["changes"] = {
  name: null, scope: null, message: null, paymentTerms: null, termsNote: null, discount: null, taxRate: null,
  items: null, issueDate: null, dueDate: null, recipientName: null, recipientEmail: null, serviceAddress: null,
  internalNotes: null, paymentLink: null,
};
const request: InvoiceDraftChatInput = {
  operation: "update", parentType: null, parentRef: null, invoiceRef: null, changes,
};
const savedLine = {
  savedLineId: "saved-1", description: "Repair", quantity: "1", unit: "", taxable: false, included: false,
  unitPrice: "100.00", priceSource: "saved" as const, priceQuote: null, catalogRef: null,
};
const findCatalog = async () => ({ id: "00000000-0000-4000-8000-000000000001",
  name: "Roof tile", unit: "each", sku: "TILE", unitPrice: "12.00" });
describe("invoice assistant Draft changes", () => {
  it("preserves unchanged values and accepts an exact requested change", async () => {
    const result = await invoiceChatDraftValues(baseline, { ...request, changes: { ...changes, scope: "Repair roof" } }, "Set scope to Repair roof", findCatalog);
    expect(result.scope).toBe("Repair roof");
    expect(result.items).toEqual(baseline.items);
  });
  it("rejects invented or partial amounts", async () => {
    const item = { ...savedLine, unitPrice: "10", priceSource: "user" as const, priceQuote: "10" };
    await expect(invoiceChatDraftValues(baseline, { ...request, changes: { ...changes, items: [item] } },
      "Change Repair price to $100", findCatalog)).rejects.toThrow(/amount or quantity/);
  });
  it("rejects omitted or duplicated saved lines without an explicit removal", async () => {
    await expect(invoiceChatDraftValues(baseline, { ...request, changes: { ...changes, items: [] } }, "Update invoice", findCatalog))
      .rejects.toThrow(/identify every line/);
    await expect(invoiceChatDraftValues(baseline, { ...request, changes: { ...changes, items: [savedLine, savedLine] } }, "Update invoice", findCatalog))
      .rejects.toThrow(/at most once/);
    expect((await invoiceChatDraftValues(baseline, { ...request, changes: { ...changes, items: [] } }, "Remove Repair", findCatalog)).items).toEqual([]);
  });
  it("requires explicit clearing and resolves only an explicitly named catalog item", async () => {
    const withLink = { ...baseline, paymentLink: "https://example.test/pay" };
    const clear = { ...request, changes: { ...changes, paymentLink: "" } };
    await expect(invoiceChatDraftValues(withLink, clear, "Change the invoice", findCatalog)).rejects.toThrow(/clearing payment link/);
    expect((await invoiceChatDraftValues(withLink, clear, "Clear the payment link", findCatalog)).paymentLink).toBe("");
    const item = { ...savedLine, savedLineId: null, description: "Roof tile", priceSource: "catalog" as const, catalogRef: "TILE" };
    const input = { ...request, changes: { ...changes, items: [item] } };
    const result = await invoiceChatDraftValues({ ...baseline, items: [] }, input, "Add 1 Roof tile from TILE", findCatalog);
    expect(result.items[0]).toMatchObject({ unitPrice: "12.00", catalog: { sku: "TILE" } });
  });
  it("does not invert requested line flags or silently change a catalog unit", async () => {
    const taxable = { ...savedLine, taxable: true };
    await expect(invoiceChatDraftValues(baseline, { ...request, changes: { ...changes, items: [taxable] } },
      "Repair is not taxable", findCatalog)).rejects.toThrow(/taxable/);
    const included = { ...savedLine, included: true };
    await expect(invoiceChatDraftValues(baseline, { ...request, changes: { ...changes, items: [included] } },
      "Repair is not included", findCatalog)).rejects.toThrow(/included/);
    const catalogBaseline = { ...baseline, items: [{ ...baseline.items[0], catalog: {
      id: "00000000-0000-4000-8000-000000000001", name: "Roof tile", unit: "each", sku: "TILE",
    } }] };
    await expect(invoiceChatDraftValues(catalogBaseline, { ...request, changes: { ...changes,
      items: [{ ...savedLine, unit: "box" }] } }, "Change Repair unit to box", findCatalog)).rejects.toThrow(/catalog unit/);
  });
});
