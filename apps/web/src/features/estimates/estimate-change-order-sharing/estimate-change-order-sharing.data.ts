import type { StatusBadgeTone } from "@salesmora/ui";
import type { DocumentPaperBusiness } from "../../documents/document-paper-header/document-paper-header";

export type EstimateChangeOrderDocument = Readonly<{
  number: string;
  estimateNumber: string;
  estimateRevision: number;
  title: string;
  business: Omit<DocumentPaperBusiness, "logoPath">;
  recipientName: string;
  validUntil: string | null;
  reason: string;
  scope: string;
  lines: readonly {
    id: string;
    action: "add" | "remove" | "replace";
    description: string;
    deltaCents: number;
  }[];
  originalTotalCents: number;
  agreedBeforeCents: number;
  deltaCents: number;
  proposedTotalCents: number;
}>;

export type ChangeOrderDeliveryValues = { email: string; subject: string };
export type ChangeOrderSharedResult = {
  customerLink?: string;
  email: "queued" | "sent" | "not-sent" | "failed" | "cancelled";
};

export const changeOrderSharingData = {
  document: "Change order document",
  paperTitle: "Change order",
  estimate: (number: string, revision: number) => `Original estimate ${number} · Revision ${revision}`,
  preparedFor: "Prepared for",
  validUntil: "Valid until",
  scope: "Proposed scope",
  reason: "Reason for change",
  lines: "Line item changes",
  noCost: "Scope change at no additional cost.",
  action: { add: "Add item", remove: "Remove agreed item", replace: "Replace agreed item" },
  originalTotal: "Original accepted total",
  agreedBefore: "Agreed total before this order",
  delta: "Proposed change",
  proposedTotal: "Total if accepted",
  unavailableAmount: "—",
  delivery: "Email delivery details",
  email: "Delivery email",
  emailHelp: "This address is used for email delivery.",
  subject: "Email subject",
  shareHint: "Sharing locks this version. The agreed total updates when staff record acceptance.",
  deliveryResult: "Delivery and customer link",
  awaiting: "Awaiting response",
  emailStatuses: {
    queued: { label: "Email queued", tone: "info" },
    sent: { label: "Email sent", tone: "success" },
    "not-sent": { label: "Published without email", tone: "neutral" },
    failed: { label: "Email delivery failed", tone: "error" },
    cancelled: { label: "Email cancelled", tone: "neutral" },
  } satisfies Record<ChangeOrderSharedResult["email"], { label: string; tone: StatusBadgeTone }>,
  deliveryMessages: {
    queued: "The email is queued for delivery.",
    sent: "The customer email was sent.",
    "not-sent": "The customer link is ready to share.",
    failed: "The email could not be delivered. The customer link is available to share.",
    cancelled: "The email did not go out. Check the customer link before sharing it.",
  },
  open: "Open customer link",
  customerLink: "Customer link",
  copy: "Copy link",
  copying: "Copying link…",
  copied: "Customer link copied.",
  copyFailed: "The link could not be copied. Select it to copy manually.",
  publicHeading: (business: string) => `Change order from ${business}`,
  publicGuidance: "Contact the business to approve, decline, or request changes.",
  print: "Print change order",
  contact: "Contact the business that sent this link for help or a current proposal.",
  unavailable: {
    expired: "This change order has expired",
    withdrawn: "This change order was withdrawn",
    unavailable: "This change order is unavailable",
  },
  stale: "The change order changed since this document was prepared. Reload and review the current draft.",
  reviewHint: "Confirming this review takes you to delivery options.",
} as const;
