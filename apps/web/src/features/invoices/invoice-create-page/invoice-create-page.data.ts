import { invoiceIntakeStoryData } from "../../documents/document-intake-page/invoice-intake-route.data";

export const invoiceCreatePageData = {
  loading: "Checking the selected customer and record...",
  loadFailed: "The invoice details could not be loaded. Try again.",
  reopenLoading: "Opening the recovered invoice...",
  reopenFailed: "The recovered invoice could not be opened. Check your access and try again.",
  recoveredId: (id: string) => `Recovered invoice ID: ${id}`,
  opening: "Opening the invoice Draft...",
  openFailed: "The invoice Draft could not be opened. Check your access and try again.",
  draftId: (id: string) => `Invoice Draft ID: ${id}`,
  backToList: "Back to invoice Drafts",
  retry: "Try again",
  back: "Back to selection",
  conversionLoadFailed: "The estimate review could not be loaded. Try again.",
  conversionUncertain: "The conversion outcome is uncertain. Resolve the pending request before starting another invoice.",
  conversionStorageFailed: "The conversion could not be started because recovery storage is unavailable. No request was sent.",
  conversionPending: "Resolve pending invoice requests before starting another conversion.",
  conversionCancelled: "The conversion was cancelled. No invoice was created by this request.",
  conversionDuplicate: "This estimate has already been converted. No new invoice was created by this request.",
  materialSearchFailed: "Materials could not be loaded. Try again, or add a custom line item.",
} as const;

export const invoiceCreatePageStoryData = {
  ...invoiceIntakeStoryData,
  userId: "invoice-create-story-user",
  invoiceId: "00000000-0000-4000-8000-000000000108",
  submissionId: "00000000-0000-4000-8000-000000000109",
};
