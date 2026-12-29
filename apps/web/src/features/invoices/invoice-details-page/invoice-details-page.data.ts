import { invoiceDetailsCardStoryData } from "../invoice-details-card/invoice-details-card.data";
import { invoiceItemsEditorStoryData } from "../invoice-items-editor/invoice-items-editor.data";
import { invoiceTermsCardStoryData } from "../invoice-terms-card/invoice-terms-card.data";
import type { InvoiceDetailsPageValues } from "./invoice-details-page";

export const invoiceDetailsPageData = {
  title: "Create invoice",
  description: "Review the invoice details before continuing.",
  deleteDraft: "Delete draft",
  deleteTitle: "Delete this invoice draft?",
  deleteDescription: (name: string) => `Permanently delete ${name}? Any unsaved changes will be lost.`,
  deleteFailed: "The invoice draft could not be deleted. Reload the draft and try again.",
  stories: {
    notice: "Page preview with fictional data. Nothing is saved, converted or sent.",
    error: "Review the invoice details before continuing.",
    updatedName: "Updated invoice",
  },
} as const;

export const invoiceDetailsPageStoryValues: InvoiceDetailsPageValues = {
  details: { ...invoiceDetailsCardStoryData.value },
  items: invoiceItemsEditorStoryData.items.map(item => ({ ...item })),
  totals: { discount: { type: "none" }, taxRate: "0" },
  terms: { ...invoiceTermsCardStoryData.value },
  scope: "Install cabinets and hardware.",
  internalNotes: "Confirm access with the office.",
  paymentLink: "",
};
