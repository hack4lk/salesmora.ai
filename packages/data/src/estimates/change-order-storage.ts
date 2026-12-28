/** Web access to change orders. The delivery migration adds narrower worker access. */
export const estimateChangeOrderGrants = {
  estimate_change_orders: { web: 'SELECT, INSERT, UPDATE (draft, status, version, "updatedAt")', worker: null },
  estimate_change_order_line_ids: { web: "SELECT, INSERT", worker: null },
  estimate_change_order_snapshots: { web: "SELECT, INSERT", worker: null },
  estimate_change_order_links: { web: "SELECT, INSERT", worker: null },
  estimate_change_order_deliveries: { web: 'SELECT, INSERT, UPDATE (status)', worker: null },
  estimate_change_order_activity: { web: "SELECT, INSERT", worker: null },
  estimate_change_order_receipts: { web: "SELECT, INSERT", worker: null },
} as const;

export const estimateChangeOrderDecisionGrants = { web: "SELECT, INSERT", worker: null } as const;

export const estimateChangeOrderDeliveryWorkerGrants = {
  estimate_change_orders: 'SELECT (id, "workspaceId", "estimateId", "estimateSnapshotId", "customerId", sequence, version, status)',
  estimate_change_order_snapshots: "SELECT",
  estimate_change_order_links: "SELECT",
  estimate_change_order_decisions: 'SELECT ("workspaceId", "orderId", "orderVersion", outcome)',
  estimate_change_order_deliveries: 'SELECT, UPDATE (status, "attemptCount", "nextAttemptAt", "sentAt", "providerMessageId")',
} as const;
