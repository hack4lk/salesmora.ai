import { estimateCreationFlowData } from "../estimate-creation-flow/estimate-creation-flow.data";
import type { CreationFlowCopy } from "../estimate-creation-flow/estimate-creation-flow";

export type ChangeOrderDraftLineKind = "add" | "remove" | "replace";

type AddedLineFields = { description: string; quantity: string; unitPrice: string; taxable?: boolean; included?: boolean; unit?: string };
type AgreedLineFields = { sourceItemId: string; affectedQuantity: string };

export type ChangeOrderDraftLine = { id: string } & (
  | ({ kind: "add" } & AddedLineFields)
  | ({ kind: "remove" } & AgreedLineFields)
  | ({ kind: "replace" } & AgreedLineFields & AddedLineFields)
);

export type ChangeOrderDraftValues = {
  title: string;
  reason: string;
  scope: string;
  validUntil: string;
  internalNotes: string;
  lines: readonly ChangeOrderDraftLine[];
};

export type ChangeOrderAgreedItem = {
  id: string;
  description: string;
  sourceOrderNumber?: string;
  availableQuantity: string;
  unitPriceCents: number | null;
};

export type ChangeOrderDraftReview = {
  pricing:
    | { state: "ready"; deltaCents: number; proposedTotalCents: number }
    | { state: "unavailable" | "stale" };
  lines?: Readonly<Record<string, {
    availableQuantity?: string;
    deltaCents?: number;
    errors?: Partial<Record<keyof AddedLineFields | keyof AgreedLineFields, string>>;
  }>>;
  details?: Partial<Record<Exclude<keyof ChangeOrderDraftValues, "lines">, string>>;
};

export function newChangeOrderDraftLine(kind: ChangeOrderDraftLineKind): ChangeOrderDraftLine {
  const id = crypto.randomUUID();
  const addition = { description: "", quantity: "1", unitPrice: "" };
  const removal = { sourceItemId: "", affectedQuantity: "1" };
  switch (kind) {
    case "add": return { id, kind, ...addition };
    case "remove": return { id, kind, ...removal };
    case "replace": return { id, kind, ...removal, ...addition };
  }
}

export const changeOrderDraftData = {
  details: "Change order details",
  title: "Title",
  reason: "Reason for change",
  scope: "Proposed scope",
  validUntil: "Valid until (optional)",
  lineItems: "Line item changes",
  lineHint: "Remove or replace items from the current agreed scope, including items added by accepted change orders.",
  noChanges: "Leave line item changes empty for a scope change at no cost.",
  lineKinds: { add: "Add item", remove: "Remove agreed item", replace: "Replace agreed item" },
  addCustom: "Add custom item",
  catalogHint: "Select a material to copy its name, unit and available selling price into this change order.",
  catalogNoPrices: "You can select materials, but catalog prices are restricted. Enter a price for the change order.",
  searchMaterialsError: "Materials could not be loaded.",
  line: (kind: string, position: number) => `${kind} · Line ${position}`,
  deleteLine: "Delete change line",
  agreedItem: "Agreed item",
  chooseItem: "Select an agreed item",
  unavailableItem: "Agreed item unavailable",
  itemName: (description: string, orderNumber: string | undefined) => orderNumber ? `${description} · ${orderNumber}` : description,
  availableQuantity: (quantity: string) => `${quantity} available`,
  quantityToRemove: "Quantity to remove",
  quantityToReplace: "Quantity to replace",
  description: "Description of new item",
  newQuantity: "New quantity",
  unitPrice: "New unit price (USD)",
  pricing: "Price impact",
  agreedTotal: "Current agreed total",
  proposedChange: "Proposed change",
  proposedTotal: "Total if accepted",
  pricingUnavailable: "Review the line item changes to confirm the proposed amounts.",
  loadError: "Change orders could not be loaded.",
  saveError: "The change order draft could not be saved.",
  saved: "Change order draft saved.",
  readOnly: "You can view this change order with your current permissions.",
  reloadDraft: "Reload saved draft",
  discard: "Discard unsaved changes to this draft?",
  stale: "The agreed scope changed. Reload the agreement before continuing with this draft.",
  reload: "Reload agreement",
  estimate: "Accepted estimate",
  estimateNumber: "Estimate",
  customer: "Customer",
  revision: (number: string, revision: number) => `${number} · Revision ${revision}`,
} as const;

export const changeOrderCreationFlowCopy = {
  ...estimateCreationFlowData,
  current: undefined,
  progress: "Change order progress",
  steps: {
    ...estimateCreationFlowData.steps,
    details: {
      label: "Details",
      title: "Define the change",
      description: "Describe the proposed scope and show how it affects the current agreement.",
    },
    review: {
      label: "Review",
      title: "Review and confirm",
      description: "Check the scope and amounts the customer will see.",
    },
    send: {
      label: "Send",
      title: "Share with your customer",
      description: "Publish a customer link and choose whether to send it by email.",
    },
  },
  backSelection: "Back to estimate",
  send: "Publish and send email",
} satisfies CreationFlowCopy;
