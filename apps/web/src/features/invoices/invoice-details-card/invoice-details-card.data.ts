import type { DocumentDetailsCopy, DocumentDetailsValues } from "../../documents/document-details-card/document-details-card";

export const invoiceDetailsCardData = {
  title: "Invoice details",
  description: "Recipient and address start with the linked record. Review them before sending.",
  readOnly: "You can view these details, but you cannot edit them.",
  name: "Invoice name",
  number: "Invoice number",
  generatedNumber: "Not yet assigned",
  revision: "Revision",
  recipientName: "Recipient name",
  recipientEmail: "Recipient email",
  recipientHint: "Review before sending.",
  serviceAddress: "Service address",
  addressHint: "Review the service address before sending.",
  confirmAddress: "Confirm before sending",
  owner: "Prepared by",
  ownerHint: "Only authorized office staff can change who prepares the invoice.",
  ownerUnavailable: "Prepared-by teammate unavailable",
  unassigned: "Unassigned",
  notProvided: "Not provided",
  nameHint: "Required, up to 120 characters.",
} satisfies DocumentDetailsCopy & { readOnly: string };

export const invoiceDetailsCardStoryData = {
  notice: "Component preview with fictional data. Nothing is saved or sent.",
  number: "INV-2048",
  updatedName: "Updated kitchen invoice",
  error: "Enter an invoice name.",
  value: {
    name: "Kitchen remodel invoice",
    recipientName: "Jordan Lee",
    recipientEmail: "jordan.lee@example.test",
    serviceAddress: "18 Maple Street, Brooklyn, NY 11201",
    ownerId: "member-alex",
  } satisfies DocumentDetailsValues,
  members: [
    { id: "member-alex", name: "Alex Morgan" },
    { id: "member-lee", name: "Lee Carter" },
  ],
} as const;
