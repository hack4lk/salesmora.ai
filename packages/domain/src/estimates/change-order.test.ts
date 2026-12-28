import { describe, expect, it } from "vitest";
import type {
  EstimateChangeOrderAgreement,
  EstimateChangeOrderLine,
  EstimateFrozenSnapshot,
  EstimateSnapshotPaperContent,
} from "@salesmora/contracts";
import { initialEstimateChangeOrderAgreement, reviewEstimateChangeOrderPricing } from "./change-order";
import { estimateSharingAmounts } from "./sharing";

const estimateId = "00000000-0000-4000-8000-000000000001";
const snapshotId = "00000000-0000-4000-8000-000000000002";
const ids = [
  "00000000-0000-4000-8000-000000000003",
  "00000000-0000-4000-8000-000000000004",
  "00000000-0000-4000-8000-000000000005",
] as const;

function item(description: string, unitPrice: string, quantity = "1", taxable = false) {
  return { description, unitPrice, quantity, taxable, included: false, unit: "each" };
}

function frozen(
  items: EstimateSnapshotPaperContent["items"],
  terms: Partial<Pick<EstimateSnapshotPaperContent, "discount" | "taxRate" | "deposit">> = {},
): EstimateFrozenSnapshot {
  const content: EstimateSnapshotPaperContent = {
    number: "EST-2048", revision: 1, name: "Kitchen remodel estimate",
    business: { name: "Harbor Home", address: "18 Maple St", phone: "", email: "estimate@example.test",
      licenseLine: "", logoPath: null, requireServiceAddress: false },
    recipientName: "Morgan Lee", recipientEmail: "", serviceAddress: "",
    estimateDate: "2026-11-10", validUntil: "2026-12-10", preparedBy: "", relatedRecord: "",
    scope: "", message: "", paymentTerms: "", termsNote: "", items,
    discount: { type: "none" }, taxRate: "0", deposit: { type: "none" }, ...terms,
  };
  const amounts = estimateSharingAmounts(content);
  if (!amounts) throw new Error("Expected a valid sample estimate.");
  return { formatVersion: 1, content, amounts };
}

function fromSnapshot(snapshot: EstimateFrozenSnapshot) {
  return initialEstimateChangeOrderAgreement(estimateId, snapshotId, snapshot);
}

function review(agreement: EstimateChangeOrderAgreement, ...lines: EstimateChangeOrderLine[]) {
  return reviewEstimateChangeOrderPricing(agreement, { basis: agreement.basis, lines });
}

function acceptedAgreement(agreement: EstimateChangeOrderAgreement, ...lines: EstimateChangeOrderLine[]) {
  const priced = review(agreement, ...lines);
  if (priced.state !== "ready") throw new Error("Expected a valid sample change.");
  return {
    ...agreement, agreedTotalCents: priced.after.totalCents, items: priced.items,
    basis: { ...agreement.basis, agreementVersion: agreement.basis.agreementVersion + 1 },
  };
}

describe("reviewEstimateChangeOrderPricing", () => {
  it("anchors to the frozen revision, creates stable references, and supports changes to an earlier order's additions", () => {
    const snapshot = frozen([item("Cabinetry and counters", "9600.00"), item("Backsplash", "400.00")]);
    const source = fromSnapshot(snapshot);
    expect(source.basis).toEqual({ estimateId, estimateSnapshotId: snapshotId, estimateRevision: 1, agreementVersion: 0 });
    expect(source.items.map(line => line.id)).toEqual([`${snapshotId}:1`, `${snapshotId}:2`]);
    const added = acceptedAgreement(source, { id: ids[0], kind: "add", item: item("Pantry shelving", "400.00", "3") });
    expect(added.agreedTotalCents).toBe(1_120_000);
    const reduced = acceptedAgreement(added, { id: ids[1], kind: "remove", sourceItemId: source.items[1].id, affectedQuantity: "1" });
    expect(reduced.agreedTotalCents).toBe(1_080_000);

    const priced = review(reduced, { id: ids[2], kind: "remove", sourceItemId: ids[0], affectedQuantity: "1" });
    expect(priced).toMatchObject({
      state: "ready", originalTotalCents: 1_000_000, deltaCents: -40_000,
      before: { totalCents: 1_080_000 }, after: { totalCents: 1_040_000 },
      lines: [{ id: ids[2], availableQuantity: "3", subtotalDeltaCents: -40_000 }],
    });
    expect(source.items).toHaveLength(2);
    expect(snapshot.content.items[1].description).toBe("Backsplash");
    if (priced.state === "ready") expect(priced.items.find(line => line.id === ids[0])?.quantity).toBe("2");
  });

  it("reuses proportional allocation of the fixed discount and tax on the resulting taxable subtotal", () => {
    const agreement = fromSnapshot(frozen([
      item("Taxable materials", "100.00", "6", true), item("Non-taxable labor", "400.00"),
    ], { discount: { type: "amount", value: "100.00" }, taxRate: "8.875" }));
    const priced = review(agreement, {
      id: ids[0], kind: "replace", sourceItemId: agreement.items[0].id, affectedQuantity: "1",
      item: item("Replacement labor", "200.00"),
    });
    expect(priced).toMatchObject({
      state: "ready",
      before: { subtotalCents: 100_000, discountCents: 10_000, taxCents: 4_793, totalCents: 94_793 },
      after: { subtotalCents: 110_000, discountCents: 10_000, taxCents: 4_034, totalCents: 104_034 },
      deltaCents: 9_241,
      lines: [{ subtotalDeltaCents: 10_000 }],
    });
    if (priced.state === "ready") expect(priced.items.map(line => [line.id, line.quantity, line.taxable])).toEqual([
      [agreement.items[0].id, "5", true], [agreement.items[1].id, "1", false], [ids[0], "1", false],
    ]);
  });

  it("recomputes the accepted percentage discount from the updated scope", () => {
    const agreement = fromSnapshot(frozen([item("Install shelving", "100.00")], { discount: { type: "percent", value: "10" } }));
    expect(review(agreement, { id: ids[0], kind: "add", item: item("Add another shelf", "100.00") })).toMatchObject({
      state: "ready",
      before: { subtotalCents: 10_000, discountCents: 1_000, totalCents: 9_000 },
      after: { subtotalCents: 20_000, discountCents: 2_000, totalCents: 18_000 },
      deltaCents: 9_000,
    });
  });

  it("reconciles fractional removals to rounded line amounts and allows an empty effective scope", () => {
    const agreement = fromSnapshot(frozen([item("Fractional service", "1.00", "0.005")]));
    const sourceItemId = agreement.items[0].id;
    expect(review(agreement,
      { id: ids[0], kind: "remove", sourceItemId, affectedQuantity: ".002" },
      { id: ids[1], kind: "remove", sourceItemId, affectedQuantity: ".003" },
    )).toMatchObject({
      state: "ready", items: [], deltaCents: -1, before: { totalCents: 1 }, after: { totalCents: 0 },
      lines: [
        { availableQuantity: "0.005", subtotalDeltaCents: -1 },
        { availableQuantity: "0.003", subtotalDeltaCents: 0 },
      ],
    });
  });

  it("keeps scope-only changes at zero and accepts explicitly included zero-price items", () => {
    const agreement = fromSnapshot(frozen([item("Install shelving", "100.00")]));
    expect(review(agreement)).toMatchObject({
      state: "ready", lines: [], deltaCents: 0, after: { totalCents: 10_000 }, depositReview: null,
    });
    expect(review(agreement, { id: ids[0], kind: "add", item: { ...item("Touch-up", "0.00"), included: true } }))
      .toMatchObject({ state: "ready", deltaCents: 0, lines: [{ subtotalDeltaCents: 0 }] });
  });

  it("blocks an excessive fixed discount without clamping and permits a discount equal to the subtotal", () => {
    const agreement = fromSnapshot(frozen([item("Shelving", "50.00", "10")], { discount: { type: "amount", value: "100.00" } }));
    const removal = { id: ids[0], kind: "remove", sourceItemId: agreement.items[0].id } as const;
    expect(review(agreement, { ...removal, affectedQuantity: "9" })).toEqual({
      state: "blocked", issue: { code: "discount-exceeds-subtotal", revisedSubtotalCents: 5_000 },
    });
    expect(review(agreement, { ...removal, affectedQuantity: "8" })).toMatchObject({
      state: "ready", after: { subtotalCents: 10_000, discountCents: 10_000, totalCents: 0 }, deltaCents: -40_000,
    });
  });

  it.each([{ type: "amount", value: "300.00" }, { type: "percent", value: "30" }] as const)(
    "flags a reduction below the original quoted deposit without changing the agreement calculation (%s)",
    deposit => {
      const snapshot = frozen([item("Shelving", "100.00", "10")], { deposit });
      const agreement = fromSnapshot(snapshot);
      const removal = { id: ids[0], kind: "remove", sourceItemId: agreement.items[0].id } as const;
      expect(review(agreement, { ...removal, affectedQuantity: "8" })).toMatchObject({
        state: "ready", after: { totalCents: 20_000 }, deltaCents: -80_000,
        depositReview: { quotedDepositCents: 30_000, differenceCents: 10_000 },
      });
      expect(review(agreement, { ...removal, affectedQuantity: "7" })).toMatchObject({
        state: "ready", after: { totalCents: 30_000 }, depositReview: null,
      });
      expect(snapshot.amounts.depositCents).toBe(30_000);
    },
  );

  it("rejects cumulative removals above the scope still available after prior operations", () => {
    const agreement = fromSnapshot(frozen([item("Shelving", "400.00", "3")]));
    const sourceItemId = agreement.items[0].id;
    expect(review(agreement,
      { id: ids[0], kind: "remove", sourceItemId, affectedQuantity: "1.25" },
      { id: ids[1], kind: "replace", sourceItemId, affectedQuantity: "1.751", item: item("Hardwood shelf", "500.00") },
    )).toEqual({
      state: "blocked", issue: { code: "quantity-exceeds-agreed-scope", lineId: ids[1], availableQuantity: "1.75" },
    });
    expect(agreement.items[0].quantity).toBe("3");
  });

  it("rejects missing scope references, new items referenced within this draft, and invalid decimals", () => {
    const agreement = fromSnapshot(frozen([item("Shelving", "400.00", "3")]));
    const removal = { id: ids[1], kind: "remove", sourceItemId: agreement.items[0].id } as const;
    expect(review(agreement, { ...removal, sourceItemId: "", affectedQuantity: "1" })).toMatchObject({
      state: "blocked", issue: { code: "unknown-agreed-item", lineId: ids[1] },
    });
    expect(review(agreement,
      { id: ids[0], kind: "add", item: item("Hardwood shelf", "500.00") },
      { ...removal, sourceItemId: ids[0], affectedQuantity: "1" },
    )).toMatchObject({ state: "blocked", issue: { code: "unknown-agreed-item", lineId: ids[1] } });
    for (const affectedQuantity of ["", "0", "-1", "1e0", "0.0001"]) {
      expect(review(agreement, { ...removal, affectedQuantity })).toMatchObject({
        state: "blocked", issue: { code: "invalid-removal-quantity", lineId: ids[1] },
      });
    }
    expect(review(agreement, { id: ids[0], kind: "add", item: item("Hardwood shelf", "0.001") })).toMatchObject({
      state: "blocked", issue: { code: "invalid-new-item", errors: { unitPrice: "unit-price" } },
    });
  });

  it("rejects duplicate change identifiers, including an identifier already present in the agreement", () => {
    const original = fromSnapshot(frozen([item("Shelving", "400.00", "3")]));
    const addition = { id: ids[0], kind: "add", item: item("Hardwood shelf", "500.00") } as const;
    expect(review(original, addition, addition)).toMatchObject({
      state: "blocked", issue: { code: "duplicate-line-id", lineId: ids[0] },
    });
    expect(review(acceptedAgreement(original, addition), addition)).toMatchObject({
      state: "blocked", issue: { code: "duplicate-line-id", lineId: ids[0] },
    });
  });

  it("rejects a different estimate, snapshot, revision, or agreement version and an inconsistent current total", () => {
    const agreement = fromSnapshot(frozen([item("Shelving", "400.00")]));
    const basis = agreement.basis;
    for (const stale of [
      { ...basis, estimateId: ids[0] }, { ...basis, estimateSnapshotId: ids[1] },
      { ...basis, estimateRevision: 2 }, { ...basis, agreementVersion: 1 },
    ]) {
      expect(reviewEstimateChangeOrderPricing(agreement, { basis: stale, lines: [] })).toEqual({ state: "stale" });
    }
    expect(review({ ...agreement, agreedTotalCents: 1 })).toEqual({ state: "blocked", issue: { code: "invalid-agreement" } });
  });

  it("enforces the existing effective item count and subtotal limits", () => {
    const atCount = fromSnapshot(frozen(Array.from({ length: 100 }, () => item("One part", "1.00"))));
    const atLimit = fromSnapshot(frozen(Array.from({ length: 10 }, () => item("Equipment", "1000000.00"))));
    const addition = { id: ids[0], kind: "add", item: item("Spare part", "1.00") } as const;
    expect(review(atCount, addition)).toEqual({ state: "blocked", issue: { code: "too-many-items" } });
    expect(review(atLimit, addition)).toEqual({ state: "blocked", issue: { code: "subtotal-limit" } });
  });
});
