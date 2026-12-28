import type {
  EstimateChangeOrderAgreedItem,
  EstimateChangeOrderAgreement,
  EstimateChangeOrderAmounts,
  EstimateChangeOrderBasis,
  EstimateChangeOrderDraft,
  EstimateChangeOrderLine,
  EstimateFrozenSnapshot,
} from "@salesmora/contracts";
import { parseEstimateDecimal } from "./decimal";
import { calculateEstimateItem, estimateItemLimits, type EstimateItemCalculation } from "./items";
import { calculateEstimateTotals, type EstimateTotalsCalculation } from "./totals";

type PricingIssue =
  | { code: "invalid-agreement" | "too-many-changes" | "too-many-items" | "subtotal-limit" }
  | { code: "discount-exceeds-subtotal"; revisedSubtotalCents: number }
  | { code: "duplicate-line-id" | "unknown-agreed-item" | "invalid-removal-quantity"; lineId: string }
  | { code: "quantity-exceeds-agreed-scope"; lineId: string; availableQuantity: string }
  | { code: "invalid-new-item"; lineId: string; errors: EstimateItemCalculation["errors"] };

type PricedChangeLine = {
  id: string;
  kind: EstimateChangeOrderLine["kind"];
  /** Difference in line amounts before tax and discount. */
  subtotalDeltaCents: number;
  availableQuantity?: string;
};

export type EstimateChangeOrderPricingReview =
  | { state: "stale" }
  | { state: "blocked"; issue: PricingIssue }
  | {
    state: "ready";
    basis: EstimateChangeOrderBasis;
    items: EstimateChangeOrderAgreedItem[];
    lines: PricedChangeLine[];
    originalTotalCents: number;
    before: EstimateChangeOrderAmounts;
    after: EstimateChangeOrderAmounts;
    deltaCents: number;
    depositReview: { quotedDepositCents: number; differenceCents: number } | null;
  };

/** Initialize from the authorized, verified accepted snapshot. Its saved item order defines the original references. */
export function initialEstimateChangeOrderAgreement(
  estimateId: string,
  estimateSnapshotId: string,
  snapshot: EstimateFrozenSnapshot,
): EstimateChangeOrderAgreement {
  return {
    basis: { estimateId, estimateSnapshotId, estimateRevision: snapshot.content.revision, agreementVersion: 0 },
    items: snapshot.content.items.map((item, index) => ({ ...item, id: `${estimateSnapshotId}:${index + 1}` })),
    taxRate: snapshot.content.taxRate,
    discount: snapshot.content.discount,
    originalTotalCents: snapshot.amounts.totalCents,
    originalDepositCents: snapshot.amounts.depositCents,
    agreedTotalCents: snapshot.amounts.totalCents,
  };
}

/** For a new review from an updated agreement, the caller must supply the current saved basis. */
function sameAgreement(left: EstimateChangeOrderBasis, right: EstimateChangeOrderBasis) {
  return left.estimateId === right.estimateId && left.estimateSnapshotId === right.estimateSnapshotId
    && left.estimateRevision === right.estimateRevision && left.agreementVersion === right.agreementVersion;
}

function blocked(issue: PricingIssue): EstimateChangeOrderPricingReview {
  return { state: "blocked", issue };
}

function quantityText(quantity: bigint) {
  const whole = quantity / 1000n;
  const fraction = String(quantity % 1000n).padStart(3, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

function amounts(calculation: EstimateTotalsCalculation): EstimateChangeOrderAmounts | null {
  const { items, discountCents, taxCents, totalCents } = calculation;
  if (items.subtotalCents === null || discountCents === null || taxCents === null || totalCents === null ||
    Object.keys(calculation.errors).length) return null;
  return { subtotalCents: items.subtotalCents, discountCents, taxCents, totalCents };
}

function calculateAgreement(items: readonly EstimateChangeOrderAgreedItem[], agreement: EstimateChangeOrderAgreement) {
  // The original deposit is a separate billing concern. Pricing the new scope does not recompute it.
  return calculateEstimateTotals({
    items, discount: agreement.discount, taxRate: agreement.taxRate, deposit: { type: "none" }, allowEmptyItems: true,
  });
}

/** Pure review. Draft saving and authorization belong to the host, and acceptance requires a fresh transactional check. */
export function reviewEstimateChangeOrderPricing(
  agreement: EstimateChangeOrderAgreement,
  draft: Pick<EstimateChangeOrderDraft, "basis" | "lines">,
): EstimateChangeOrderPricingReview {
  if (!sameAgreement(agreement.basis, draft.basis)) return { state: "stale" };
  if (draft.lines.length > estimateItemLimits.count) return blocked({ code: "too-many-changes" });

  const originalScope = new Map(agreement.items.map(item => [item.id, item]));
  const before = amounts(calculateAgreement(agreement.items, agreement));
  if (!before || before.totalCents !== agreement.agreedTotalCents || originalScope.size !== agreement.items.length
    || !Number.isSafeInteger(agreement.originalTotalCents) || !Number.isSafeInteger(agreement.originalDepositCents)
    || agreement.originalDepositCents < 0 || agreement.originalDepositCents > agreement.originalTotalCents
    || (agreement.basis.agreementVersion === 0 && agreement.originalTotalCents !== before.totalCents)) {
    return blocked({ code: "invalid-agreement" });
  }

  const scope = new Map(originalScope);
  const operationIds = new Set<string>();
  const lines: PricedChangeLine[] = [];
  for (const line of draft.lines) {
    if (operationIds.has(line.id) || originalScope.has(line.id)) {
      return blocked({ code: "duplicate-line-id", lineId: line.id });
    }
    operationIds.add(line.id);

    let addedCents = 0;
    if (line.kind !== "remove") {
      const addition = calculateEstimateItem(line.item);
      if (addition.amountCents === null || Object.keys(addition.errors).length) {
        return blocked({ code: "invalid-new-item", lineId: line.id, errors: addition.errors });
      }
      addedCents = addition.amountCents;
    }

    let removedCents = 0;
    let availableQuantity: string | undefined;
    if (line.kind !== "add") {
      if (!originalScope.has(line.sourceItemId)) return blocked({ code: "unknown-agreed-item", lineId: line.id });
      const quantity = parseEstimateDecimal(line.affectedQuantity, 3, 9);
      if (quantity === null || quantity <= 0n) return blocked({ code: "invalid-removal-quantity", lineId: line.id });

      const current = scope.get(line.sourceItemId);
      const available = current ? parseEstimateDecimal(current.quantity, 3, 9) : 0n;
      if (available === null) return blocked({ code: "invalid-agreement" });
      availableQuantity = quantityText(available);
      if (!current || quantity > available) {
        return blocked({ code: "quantity-exceeds-agreed-scope", lineId: line.id, availableQuantity });
      }

      const remainder = available - quantity;
      const originalAmount = calculateEstimateItem(current).amountCents;
      const remainderItem = { ...current, quantity: quantityText(remainder) };
      const remainderAmount = remainder ? calculateEstimateItem(remainderItem).amountCents : 0;
      if (originalAmount === null || remainderAmount === null) return blocked({ code: "invalid-agreement" });
      // The reduction is the change in the rounded line amount, including fractional removals.
      removedCents = originalAmount - remainderAmount;
      if (remainder) scope.set(current.id, remainderItem);
      else scope.delete(current.id);
    }

    // The operation identifier also identifies the new effective item after acceptance.
    if (line.kind !== "remove") scope.set(line.id, { ...line.item, id: line.id });
    lines.push({
      id: line.id, kind: line.kind, subtotalDeltaCents: addedCents - removedCents,
      ...(availableQuantity === undefined ? {} : { availableQuantity }),
    });
  }

  const items = [...scope.values()];
  const calculated = calculateAgreement(items, agreement);
  const after = amounts(calculated);
  if (!after) {
    if (calculated.items.error === "too-many-items" || calculated.items.error === "subtotal-limit") {
      return blocked({ code: calculated.items.error });
    }
    if (calculated.errors.discount === "discount-exceeds-subtotal" && calculated.items.subtotalCents !== null) {
      return blocked({ code: "discount-exceeds-subtotal", revisedSubtotalCents: calculated.items.subtotalCents });
    }
    return blocked({ code: "invalid-agreement" });
  }

  const deltaCents = after.totalCents - before.totalCents;
  const depositReview = after.totalCents < agreement.originalDepositCents
    ? { quotedDepositCents: agreement.originalDepositCents, differenceCents: agreement.originalDepositCents - after.totalCents }
    : null;
  return {
    state: "ready", basis: agreement.basis, items, lines, originalTotalCents: agreement.originalTotalCents,
    before, after, deltaCents, depositReview,
  };
}
