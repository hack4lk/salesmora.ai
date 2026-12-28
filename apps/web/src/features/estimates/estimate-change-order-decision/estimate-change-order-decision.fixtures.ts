import { pendingView } from "../estimate-change-orders/estimate-change-orders.fixtures";
import type {
  ChangeOrderDecisionEvent,
  ChangeOrderDecisionInput,
  ChangeOrderDecisionReview,
  ChangeOrderRecordedDecision,
} from "./estimate-change-order-decision.data";

export const recordReview: ChangeOrderDecisionReview = {
  state: "ready",
  mode: "record",
  order: {
    id: "lighting", version: 2, number: "CO-03", title: "Add under-cabinet lighting",
    estimateNumber: "EST-2048", recipient: "Morgan Lee", agreedBeforeCents: 1_080_000,
    proposedDeltaCents: 30_000, proposedTotalCents: 1_110_000,
  },
  today: "2026-11-18",
  timezone: "America/New_York",
};

export const blankDecision: ChangeOrderDecisionInput = {
  outcome: "accepted", decisionDate: recordReview.today, channel: "", note: "", reason: "",
};

export const originalDecision: ChangeOrderRecordedDecision = {
  id: "original-decision", outcome: "accepted", decisionDate: "2026-11-17", channel: "email",
  note: "Customer confirmed the revised scope.",
};

export const correctReview: ChangeOrderDecisionReview = {
  ...recordReview,
  mode: "correct",
  order: { ...recordReview.order, version: 3 },
  currentAgreedCents: 1_125_000,
  previous: originalDecision,
};

export const decisionHistory: readonly ChangeOrderDecisionEvent[] = [
  { kind: "shared", id: "shared-event" },
  { kind: "recorded", id: "recorded-event", decision: originalDecision },
  {
    kind: "corrected", id: "correction-event",
    decision: { ...originalDecision, id: "corrected-decision", channel: "phone" },
    reason: "Verified the customer called the office.",
  },
];

export function mockDecisionView(decision: ChangeOrderRecordedDecision) {
  const accepted = decision.outcome === "accepted";
  return {
    ...pendingView,
    acceptedDeltaCents: accepted ? 110_000 : pendingView.acceptedDeltaCents,
    agreedTotalCents: accepted ? recordReview.order.proposedTotalCents : pendingView.agreedTotalCents,
    orders: pendingView.orders.map(order => order.id === recordReview.order.id
      ? { ...order, status: decision.outcome, decisionDate: decision.decisionDate, proposedTotalCents: null }
      : order),
  };
}
