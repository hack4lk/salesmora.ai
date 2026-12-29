import type { ChangeOrderDeliveryValues, ChangeOrderSharedResult, EstimateChangeOrderDocument } from "./estimate-change-order-sharing.data";

export const additionDocument: EstimateChangeOrderDocument = {
  number: "CO-03",
  estimateNumber: "EST-2048",
  estimateRevision: 1,
  title: "Add under-cabinet lighting",
  business: {
    name: "Harbor Home Renovation",
    address: "245 Atlantic Avenue\nBrooklyn, NY 11201",
    phone: "(718) 555-0148",
    email: "estimates@example.test",
    licenseLine: "",
  },
  recipientName: "Morgan Lee",
  validUntil: "2026-12-31",
  reason: "Customer requested additional task lighting.",
  scope: "Supply and install two LED fixtures below the existing cabinet run.",
  lines: [{ id: "lighting", action: "add", description: "LED fixture and installation · 2 × $150.00", deltaCents: 30_000 }],
  originalTotalCents: 1_000_000,
  agreedBeforeCents: 1_080_000,
  deltaCents: 30_000,
  proposedTotalCents: 1_110_000,
};

export const reductionDocument: EstimateChangeOrderDocument = {
  ...additionDocument,
  title: "Remove one pantry shelf",
  reason: "Customer requested more clearance in the pantry.",
  scope: "Install two pantry shelves instead of three.",
  lines: [{ id: "shelf", action: "remove", description: "Pantry shelf and installation · 1 × $400.00", deltaCents: -40_000 }],
  deltaCents: -40_000,
  proposedTotalCents: 1_040_000,
};

export const noCostDocument: EstimateChangeOrderDocument = {
  ...additionDocument,
  title: "Confirm cabinet installation sequence",
  reason: "Customer requested clarification about access.",
  scope: "Install the north cabinet run before the south run to keep the pantry accessible.",
  lines: [],
  deltaCents: 0,
  proposedTotalCents: 1_080_000,
};

export const deliveryValues: ChangeOrderDeliveryValues = {
  email: "morgan@example.test",
  subject: "Change order CO-03 from Harbor Home Renovation",
};

export const sharedLink = "/?path=/story/estimates-public-change-order--available";

export function sharedResult(email: ChangeOrderSharedResult["email"]): ChangeOrderSharedResult {
  return { customerLink: sharedLink, email };
}
