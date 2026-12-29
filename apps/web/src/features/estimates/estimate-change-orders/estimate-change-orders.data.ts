import type { StatusBadgeTone } from "@salesmora/ui";

export type EstimateChangeOrderStatus =
  | "draft"
  | "awaiting-response"
  | "accepted"
  | "declined"
  | "expired"
  | "withdrawn";

export type EstimateChangeOrderRow = {
  id: string;
  number: string;
  title: string;
  status: EstimateChangeOrderStatus;
  deltaCents: number | null;
  proposedTotalCents?: number | null;
  decisionDate?: string;
  canOpen?: boolean;
};

/** The host supplies amounts from the accepted estimate and its current agreement. */
export type EstimateChangeOrdersView = {
  originalTotalCents: number;
  acceptedDeltaCents: number;
  agreedTotalCents: number;
  orders: readonly EstimateChangeOrderRow[];
};

export function isOpenEstimateChangeOrder(status: EstimateChangeOrderStatus) {
  return status === "draft" || status === "awaiting-response";
}

export const estimateChangeOrdersData = {
  title: "Change orders",
  create: "Create Revision/Change Order",
  empty: "No change orders yet.",
  createHint: "Use the estimate actions menu to start one.",
  originalTotal: "Original accepted total",
  acceptedDelta: "Net accepted changes",
  agreedTotal: "Current agreed total",
  proposedTotal: "Total if accepted",
  statuses: {
    draft: { label: "Draft", tone: "neutral" },
    "awaiting-response": { label: "Awaiting response", tone: "warning" },
    accepted: { label: "Accepted", tone: "success" },
    declined: { label: "Declined", tone: "error" },
    expired: { label: "Expired", tone: "warning" },
    withdrawn: { label: "Withdrawn", tone: "neutral" },
  } satisfies Record<EstimateChangeOrderStatus, { label: string; tone: StatusBadgeTone }>,
  open: {
    draft: "Continue draft",
    "awaiting-response": "View pending order",
    accepted: "View recorded decision",
    declined: "View recorded decision",
    expired: "View change order",
    withdrawn: "View change order",
  } satisfies Record<EstimateChangeOrderStatus, string>,
} as const;
