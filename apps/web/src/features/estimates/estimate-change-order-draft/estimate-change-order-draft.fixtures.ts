import type {
  ChangeOrderDraftLine,
  ChangeOrderDraftReview,
  ChangeOrderDraftValues,
} from "./estimate-change-order-draft.data";
import type { EstimateChangeOrderDraftProps } from "./estimate-change-order-draft";

export const changeOrderSourceFixture: EstimateChangeOrderDraftProps["source"] = {
  estimateNumber: "EST-2048",
  revision: 1,
  customerName: "Morgan Lee",
  agreedTotalCents: 1_080_000,
  items: [
    { id: "cabinets", description: "Cabinetry and installation", availableQuantity: "1", unitPriceCents: 760_000 },
    { id: "counter", description: "Countertop preparation and fitting", availableQuantity: "1", unitPriceCents: 200_000 },
    { id: "pantry", description: "Pantry shelving", sourceOrderNumber: "CO-01", availableQuantity: "3", unitPriceCents: 40_000 },
  ],
};

export const blankDraft: ChangeOrderDraftValues = {
  title: "", reason: "", scope: "", validUntil: "", internalNotes: "", lines: [],
};

export const additionDraft: ChangeOrderDraftValues = {
  ...blankDraft,
  title: "Add under-cabinet lighting",
  reason: "Customer requested additional task lighting.",
  scope: "Supply and install two LED fixtures below the existing cabinet run.",
  validUntil: "2026-12-31",
  internalNotes: "Confirm the fixture finish with the supplier.",
  lines: [{ id: "lighting", kind: "add", description: "LED fixture and installation", quantity: "2", unitPrice: "150.00" }],
};

export const removalDraft: ChangeOrderDraftValues = {
  ...blankDraft,
  title: "Remove one pantry shelf",
  reason: "Customer requested more clearance in the pantry.",
  scope: "Install two pantry shelves instead of three.",
  lines: [{ id: "shelf-removal", kind: "remove", sourceItemId: "pantry", affectedQuantity: "1" }],
};

export const replacementDraft: ChangeOrderDraftValues = {
  ...blankDraft,
  title: "Upgrade two pantry shelves",
  reason: "Customer selected a different finish.",
  scope: "Install two hardwood shelves in place of two standard pantry shelves.",
  lines: [{
    id: "shelf-replacement", kind: "replace", sourceItemId: "pantry", affectedQuantity: "2",
    description: "Hardwood shelf and installation", quantity: "2", unitPrice: "500.00",
  }],
};

export const scopeOnlyDraft: ChangeOrderDraftValues = {
  ...blankDraft,
  title: "Confirm cabinet installation sequence",
  reason: "Customer requested clarification about access.",
  scope: "Install the north cabinet run before the south run to keep the pantry accessible.",
};

export const excessiveRemovalDraft: ChangeOrderDraftValues = {
  ...removalDraft,
  lines: [{ id: "shelf-removal", kind: "remove", sourceItemId: "pantry", affectedQuantity: "4" }],
};

function mockLineQuote(line: ChangeOrderDraftLine) {
  if (line.kind === "add" && line.description === "LED fixture and installation" && line.quantity === "2" && line.unitPrice === "150.00") {
    return { deltaCents: 30_000, proposedTotalCents: 1_110_000 };
  }
  if (line.kind === "remove" && line.sourceItemId === "pantry" && line.affectedQuantity === "1") {
    return { deltaCents: -40_000, proposedTotalCents: 1_040_000 };
  }
  if (line.kind === "replace" && line.sourceItemId === "pantry" && line.affectedQuantity === "2" &&
    line.description === "Hardwood shelf and installation" && line.quantity === "2" && line.unitPrice === "500.00") {
    return { deltaCents: 20_000, proposedTotalCents: 1_100_000 };
  }
  return null;
}

/** Canned review responses for the prototype examples. Production pricing belongs to the host. */
export function mockChangeOrderReview(value: ChangeOrderDraftValues): ChangeOrderDraftReview {
  if (value.lines.length === 0 && value.scope.trim()) {
    return { pricing: { state: "ready", deltaCents: 0, proposedTotalCents: 1_080_000 } };
  }
  if (value.lines.length !== 1) return { pricing: { state: "unavailable" } };

  const [line] = value.lines;
  const quote = mockLineQuote(line);
  if (quote) {
    return { pricing: { state: "ready", ...quote }, lines: { [line.id]: { deltaCents: quote.deltaCents } } };
  }
  if (line.kind !== "add" && line.sourceItemId === "pantry" && Number(line.affectedQuantity) > 3) {
    return {
      pricing: { state: "unavailable" },
      lines: { [line.id]: { availableQuantity: "3", errors: { affectedQuantity: "Enter a quantity within the remaining agreed scope." } } },
    };
  }
  return { pricing: { state: "unavailable" } };
}
