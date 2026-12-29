import type { EstimateChangeOrderRow, EstimateChangeOrdersView } from "./estimate-change-orders.data";

export const emptyView: EstimateChangeOrdersView = {
  originalTotalCents: 1_000_000,
  acceptedDeltaCents: 0,
  agreedTotalCents: 1_000_000,
  orders: [],
};
export const acceptedView: EstimateChangeOrdersView = {
  originalTotalCents: 1_000_000,
  acceptedDeltaCents: 80_000,
  agreedTotalCents: 1_080_000,
  orders: [
    { id: "pantry", number: "CO-01", title: "Add pantry shelving", status: "accepted", deltaCents: 120_000, decisionDate: "2026-10-18" },
    { id: "backsplash", number: "CO-02", title: "Remove tile backsplash", status: "accepted", deltaCents: -40_000, decisionDate: "2026-10-21" },
  ],
};
const lightingOrder: EstimateChangeOrderRow = {
  id: "lighting", number: "CO-03", title: "Add under-cabinet lighting", status: "draft",
  deltaCents: 30_000, proposedTotalCents: 1_110_000, canOpen: true,
};
export const draftView: EstimateChangeOrdersView = {
  ...acceptedView,
  orders: [...acceptedView.orders, lightingOrder],
};

export const pendingView: EstimateChangeOrdersView = {
  ...acceptedView,
  orders: [...acceptedView.orders, { ...lightingOrder, status: "awaiting-response" }],
};

export const readOnlyView: EstimateChangeOrdersView = {
  ...acceptedView,
  orders: [...acceptedView.orders, { ...lightingOrder, canOpen: false }],
};
