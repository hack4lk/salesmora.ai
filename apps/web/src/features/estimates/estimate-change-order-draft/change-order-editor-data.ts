import type { EstimateChangeOrderDraft, EstimateChangeOrderEditorSource } from "@salesmora/contracts";
import { estimateChangeOrderShareableDraftSchema } from "@salesmora/contracts";
import { parseEstimateDecimal, reviewEstimateChangeOrderPricing } from "@salesmora/domain";
import type { EstimateChangeOrderDocument as StoredChangeOrderDocument } from "@salesmora/contracts";
import type { EstimateChangeOrderDocument } from "../estimate-change-order-sharing/estimate-change-order-sharing.data";
import type { ChangeOrderDraftReview, ChangeOrderDraftValues } from "./estimate-change-order-draft.data";

export const emptyChangeOrderDraft: ChangeOrderDraftValues = { title: "", reason: "", scope: "", validUntil: "", internalNotes: "", lines: [] };

export function changeOrderEditorValues(draft: EstimateChangeOrderDraft): ChangeOrderDraftValues {
  return {
    title: draft.title, reason: draft.reason, scope: draft.scope, validUntil: draft.validUntil, internalNotes: draft.internalNotes,
    lines: draft.lines.map(line => {
      if (line.kind === "remove") return line;
      const { item, ...operation } = line;
      return { ...operation, ...item };
    }),
  };
}

export function changeOrderDraftPayload(value: ChangeOrderDraftValues, basis: EstimateChangeOrderDraft["basis"]): EstimateChangeOrderDraft {
  return {
    ...value, basis,
    lines: value.lines.map(line => {
      if (line.kind === "remove") return line;
      const { description, quantity, unitPrice, taxable = false, included = false, unit = "", ...operation } = line;
      return { ...operation, item: { description, quantity, unitPrice, taxable, included, unit } };
    }),
  };
}

export function changeOrderEditorPresentation(editor: EstimateChangeOrderEditorSource) {
  return {
    estimateNumber: editor.estimateNumber, revision: editor.agreement.basis.estimateRevision, customerName: editor.customerName,
    agreedTotalCents: editor.agreement.agreedTotalCents,
    items: editor.agreement.items.map(item => {
      const cents = parseEstimateDecimal(item.unitPrice, 2, 7);
      return { id: item.id, description: item.description, availableQuantity: item.quantity,
        unitPriceCents: cents === null ? null : Number(cents), sourceOrderNumber: editor.sourceOrderNumbers[item.id] };
    }),
  };
}

export function changeOrderDraftReview(editor: EstimateChangeOrderEditorSource, draft: EstimateChangeOrderDraft) {
  const pricing = reviewEstimateChangeOrderPricing(editor.agreement, draft);
  const invalidDate = draft.validUntil !== "" && draft.validUntil < editor.today;
  const review: ChangeOrderDraftReview = {
    pricing: { state: pricing.state === "stale" ? "stale" : "unavailable" },
    ...(invalidDate && { details: { validUntil: "Enter a valid-until date of today or later." } }),
  };
  if (pricing.state === "ready") {
    review.pricing = { state: "ready", deltaCents: pricing.deltaCents, proposedTotalCents: pricing.after.totalCents };
    review.lines = Object.fromEntries(pricing.lines.map(line => [line.id, {
      availableQuantity: line.availableQuantity, deltaCents: line.subtotalDeltaCents,
    }]));
  }
  let issue: string | undefined;
  if (pricing.state === "blocked") {
    const reason = pricing.issue;
    switch (reason.code) {
      case "discount-exceeds-subtotal":
        issue = "The fixed discount exceeds the revised subtotal. Update the scope before sharing.";
        break;
      case "quantity-exceeds-agreed-scope":
        review.lines = { [reason.lineId]: { availableQuantity: reason.availableQuantity,
          errors: { affectedQuantity: `Only ${reason.availableQuantity} available for this change.` } } };
        break;
      case "unknown-agreed-item":
        review.lines = { [reason.lineId]: { errors: { sourceItemId: "Choose an item from the agreed scope." } } };
        break;
      case "invalid-removal-quantity":
        review.lines = { [reason.lineId]: { errors: { affectedQuantity: "Enter a positive quantity with up to three decimal places." } } };
        break;
      case "invalid-new-item":
        review.lines = { [reason.lineId]: { errors: {
          description: reason.errors.description ? "Enter a description." : undefined,
          quantity: reason.errors.quantity ? "Enter a positive quantity with up to three decimal places." : undefined,
          unitPrice: reason.errors.unitPrice || reason.errors.amount ? "Enter a valid price or mark the item as included." : undefined,
        } } };
        break;
    }
  }
  return { review, issue, canReview: pricing.state === "ready" && !invalidDate &&
    estimateChangeOrderShareableDraftSchema.safeParse(draft).success };
}

export function changeOrderPaperDocument(document: StoredChangeOrderDocument): EstimateChangeOrderDocument {
  return {
    ...document, agreedBeforeCents: document.before.totalCents, proposedTotalCents: document.after.totalCents,
    lines: document.lines.map(line => ({ id: line.id, action: line.kind, description: line.description, deltaCents: line.subtotalDeltaCents })),
  };
}

export function estimateChangeOrderPath(workspaceId: string, estimateId: string, orderId?: string, review = false) {
  const estimate = `/estimates/${encodeURIComponent(estimateId)}`;
  const query = new URLSearchParams({ workspace: workspaceId });
  if (review) query.set("review", "1");
  return `${estimate}${orderId ? `/change-orders/${encodeURIComponent(orderId)}` : ""}?${query}`;
}

export function estimateChangeOrderApiPath(workspaceId: string, estimateId: string, orderId?: string, route?: "link" | "decision") {
  return `/api/estimates/${encodeURIComponent(estimateId)}/change-orders${orderId ? `/${encodeURIComponent(orderId)}${route ? `/${route}` : ""}` : ""}?workspace=${encodeURIComponent(workspaceId)}`;
}
