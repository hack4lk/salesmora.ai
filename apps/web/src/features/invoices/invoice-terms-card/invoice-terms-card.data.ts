import { estimateTermsCardData } from "../../estimates/estimate-terms-card/estimate-terms-card.data";
import type { DocumentTermsCopy } from "../../documents/document-terms-card/document-terms-card";

export const invoiceTermsCardData = {
  title: "Message and terms",
  description: "Add information shown to your customer.",
  readOnly: "You can view these terms, but you cannot edit them.",
  notProvided: estimateTermsCardData.notProvided,
  optional: estimateTermsCardData.optional,
  count: estimateTermsCardData.count,
  preset: estimateTermsCardData.preset,
  choosePreset: estimateTermsCardData.choosePreset,
  fields: {
    message: { ...estimateTermsCardData.fields.message, hint: "Explain what happens next. Shown with the invoice." },
    paymentTerms: { ...estimateTermsCardData.fields.paymentTerms, hint: "Enter the payment terms shown to your customer." },
    termsNote: estimateTermsCardData.fields.termsNote,
  },
  issueDate: "Issue date",
  dueDate: "Due date",
} satisfies DocumentTermsCopy & { issueDate: string; dueDate: string };

export const invoiceTermsCardStoryData = {
  notice: "Component preview with fictional terms. Nothing is saved or sent; date rules will be reviewed separately.",
  value: {
    message: "Thank you for choosing Harbor Home Services.",
    issueDate: "",
    dueDate: "",
    paymentTerms: "Payment due as shown on the invoice.",
    termsNote: "Confirm site access before scheduling.",
  },
  updatedMessage: "Thank you for working with us.",
  issueDate: "2026-11-26",
  dueDate: "2026-12-26",
  dateError: "Review the due date before continuing.",
  messageError: "Review the customer message.",
} as const;
