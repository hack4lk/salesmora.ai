import type { EstimateDecisionChannel, EstimateDecisionOutcome } from "../estimate-preview.types";
import { estimateDecisionDialogData as estimateDecision } from "../estimate-decision-dialog/estimate-decision-dialog.data";

export type ChangeOrderRecordedDecision = {
  id: string;
  outcome: EstimateDecisionOutcome;
  decisionDate: string;
  channel: EstimateDecisionChannel;
  note: string;
};

export type ChangeOrderDecisionReview = {
  state: "ready";
  order: {
    id: string;
    version: number;
    number: string;
    title: string;
    estimateNumber: string;
    recipient: string;
    agreedBeforeCents: number;
    proposedDeltaCents: number;
    proposedTotalCents: number;
  };
  today: string;
  timezone: string;
} & ({ mode: "record" } | { mode: "correct"; previous: ChangeOrderRecordedDecision; currentAgreedCents: number });

export type ChangeOrderDecisionInput = {
  outcome: EstimateDecisionOutcome;
  decisionDate: string;
  channel: EstimateDecisionChannel | "";
  note: string;
  reason: string;
};

export type ChangeOrderDecisionCommand = {
  orderId: string;
  expectedVersion: number;
  decisionDate: string;
  channel: EstimateDecisionChannel;
  note: string;
} & (
  | { mode: "record"; outcome: EstimateDecisionOutcome }
  | { mode: "correct"; previousDecisionId: string; reason: string }
);

export type ChangeOrderDecisionEvent =
  | { kind: "shared"; id: string }
  | { kind: "recorded"; id: string; decision: ChangeOrderRecordedDecision }
  | { kind: "corrected"; id: string; decision: ChangeOrderRecordedDecision; reason: string };

export const changeOrderDecisionData = {
  ...estimateDecision,
  description: "Record the decision you received from the customer.",
  correctionTitle: "Correct decision details",
  correctionDescription: "Update the decision date, channel, or staff note. The original entry and correction stay in history.",
  agreedBefore: "Agreed total before this order",
  applied: "Change applied to agreement",
  alreadyApplied: "Change already reflected in agreement",
  agreedAfter: "Agreed total after confirmation",
  agreement: "Current agreed total",
  acceptedEffect: "Acceptance updates the agreed scope and total. Billing is reviewed separately.",
  declinedEffect: "Decline keeps the order in history. The agreed scope and total stay the same.",
  correctedEffect: "The outcome and agreed total stay the same.",
  stale: "The order or its decision changed. Reload and review the latest version before confirming.",
  denied: "You do not have permission to record or correct this change order decision.",
  status: "Change order status",
  awaiting: "Awaiting response",
  awaitingHint: "Record the customer's response once you receive it.",
  markAccepted: "Mark accepted",
  markDeclined: "Mark declined",
  currentDecision: "Current decision",
  readOnly: "You can view this order with your current permissions.",
  history: "Change order history",
  emptyHistory: "No activity yet.",
  events: {
    shared: "Change order shared with customer",
    recorded: "Customer decision recorded",
    corrected: "Decision details corrected",
  },
} as const;
