import { describe, expect, it } from "vitest";
import { invoicePaperFixture as content, invoicePaperIssuedFixture as issued } from "./invoice-paper.data";
import { isInvoicePaperLogoPath, reviewInvoicePaper } from "./invoice-paper.preview";

describe("invoice paper review", () => {
  it("calculates Draft amounts without an estimate deposit", () => {
    const result = reviewInvoicePaper({ state: "draft", content });
    expect(result?.calculation.totalCents).toBe(100000);
    expect(result?.calculation.balanceCents).toBe(100000);
  });
  it("leaves invalid Draft amounts unavailable", () => {
    const result = reviewInvoicePaper({ state: "draft", content: { ...content, items: [{ ...content.items[0], quantity: "" }] } });
    expect(result?.calculation.items.subtotalCents).toBeNull();
    expect(result?.calculation.totalCents).toBeNull();
  });
  it("uses the shared discount and tax calculation", () => {
    const result = reviewInvoicePaper({ state: "draft", content: { ...content,
      items: [{ ...content.items[0], taxable: true }], discount: { type: "percent", value: "10" }, taxRate: "5" } });
    expect(result?.calculation.discountCents).toBe(10000);
    expect(result?.calculation.taxCents).toBe(4500);
    expect(result?.calculation.totalCents).toBe(94500);
  });
  it("uses consistent captured issued amounts and blocks mismatches", () => {
    expect(reviewInvoicePaper(issued)?.amounts).toBe(issued.amounts);
    expect(reviewInvoicePaper({ ...issued, amounts: { ...issued.amounts, totalCents: 0 } })).toBeNull();
    expect(reviewInvoicePaper({ ...issued, amounts: { ...issued.amounts, lineAmountsCents: new Array<number>(1) } })).toBeNull();
    expect(reviewInvoicePaper({ ...issued, content: { ...content, items: new Array<(typeof content.items)[number]>(1) },
      amounts: { lineAmountsCents: new Array<number>(1), subtotalCents: 0, discountCents: 0, taxCents: 0, totalCents: 0 } })).toBeNull();
    expect(reviewInvoicePaper({ ...issued, content: { ...content, items: [{ ...content.items[0], unitPrice: "999" }] } })).toBeNull();
  });
  it("blocks unsafe links and invalid nonempty dates for issued previews", () => {
    expect(reviewInvoicePaper({ ...issued, content: { ...content, paymentLink: "javascript:alert(1)" } })).toBeNull();
    expect(reviewInvoicePaper({ ...issued, content: { ...content, dueDate: "2026-02-30" } })).toBeNull();
    expect(reviewInvoicePaper({ ...issued, content: { ...content, business: { ...content.business, logoPath: "https://example.test/logo.png" } } })).toBeNull();
  });
  it("allows only the exact invoice review-logo query shape", () => {
    const path = `/api/invoices/00000000-0000-4000-8000-000000000001/review-logo?version=1&reviewHash=${"a".repeat(64)}`;
    expect(isInvoicePaperLogoPath(path)).toBe(true);
    for (const invalid of [path + "&extra=1", path.replace("version=1", "version=01"),
      path.replace("/api/invoices/", "//api/invoices/"), "/other?version=1", path.replace("reviewHash=", "reviewHash=x")]) {
      expect(isInvoicePaperLogoPath(invalid)).toBe(false);
    }
  });
  it("allows only a correctly shaped public invoice logo path", () => {
    const path = `/api/public/invoices/${"a".repeat(43)}/logo`;
    expect(isInvoicePaperLogoPath(path)).toBe(true);
    expect(isInvoicePaperLogoPath(`${path}/extra`)).toBe(false);
    expect(isInvoicePaperLogoPath("/api/public/invoices/short/logo")).toBe(false);
  });
  it.each(["loading", "error", "unavailable"] as const)("never falls back to content for %s", state => {
    expect(reviewInvoicePaper({ state })).toBeNull();
  });
});
