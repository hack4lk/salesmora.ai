import { invoiceRecoveryData } from "../invoice-recovery/invoice-recovery.data";

export const invoiceDraftEditorData = {
  loading: "Loading invoice draft...",
  loadFailed: "The invoice draft could not be loaded.",
  loadRetry: "Try again",
  loadBack: "Back to selection",
  loadId: (id: string) => `Invoice ID: ${id}`,
  saveFailed: "The draft could not be saved. Your changes are retained.",
  invalid: "Check the invoice details and amounts before saving.",
  invalidName: "Enter an invoice name of 120 characters or fewer.",
  saved: "Draft saved.",
  savedRefreshFailed: "Draft saved, but current access could not be refreshed. Reopen the draft before editing.",
  uncertain: "The save was not confirmed. Retry or resolve the pending submission before creating another invoice.",
  ...invoiceRecoveryData,
  stale: "The customer or linked record changed. Restore the original relationship before editing.",
  unavailable: "The linked customer or record is unavailable with your current access.",
  conflict: "This invoice changed. Your edits are retained; reopen the current draft before saving.",
  leaveTitle: "Discard unsaved changes?",
  leaveDescription: "Your unsaved invoice changes will be lost.",
  leaveUncertain: "The save result is uncertain. Its browser copy will remain available for recovery.",
  discard: "Leave",
  stay: "Keep editing",
} as const;
