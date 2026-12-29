import { describe, expect, it } from "vitest";
import {
  estimateChangeOrderDocumentSchema, estimateChangeOrderDraftSchema, estimateChangeOrderShareableDraftSchema,
  recordEstimateChangeOrderDecisionSchema,
} from "./estimate-change-order";

const lineId = "00000000-0000-4000-8000-000000000003";
const draft = {
  basis: {
    estimateId: "00000000-0000-4000-8000-000000000001", estimateRevision: 1,
    estimateSnapshotId: "00000000-0000-4000-8000-000000000002", agreementVersion: 0,
  },
  title: "", reason: "", scope: "", validUntil: "", internalNotes: "Staff draft note",
  lines: [{ id: lineId, kind: "remove", sourceItemId: "", affectedQuantity: "" }],
};

const document = {
  number: "CO-01", estimateNumber: "EST-2048", estimateRevision: 1,
  title: "Remove tile backsplash", business: {
    name: "Harbor Home", address: "", phone: "", email: "estimates@example.test", licenseLine: "",
  },
  recipientName: "Morgan Lee", validUntil: null,
  reason: "Customer requested a reduction.", scope: "Remove the backsplash from the work.",
  lines: [{ id: lineId, kind: "remove", description: "Tile backsplash", subtotalDeltaCents: -40_000 }],
  originalTotalCents: 1_000_000,
  before: { subtotalCents: 1_000_000, discountCents: 0, taxCents: 0, totalCents: 1_000_000 },
  after: { subtotalCents: 960_000, discountCents: 0, taxCents: 0, totalCents: 960_000 },
  deltaCents: -40_000,
};

describe("estimate change order contracts", () => {
  it("keeps incomplete drafts saveable and requires content for sharing", () => {
    expect(estimateChangeOrderDraftSchema.parse(draft)).toEqual(draft);
    expect(estimateChangeOrderShareableDraftSchema.safeParse(draft).success).toBe(false);
    expect(estimateChangeOrderShareableDraftSchema.safeParse({
      ...draft, title: document.title, reason: document.reason, scope: document.scope, lines: [],
    }).success).toBe(true);
  });

  it("keeps client-supplied totals and irrelevant line fields out of the staff draft envelope", () => {
    expect(estimateChangeOrderDraftSchema.safeParse({ ...draft, deltaCents: -40_000 }).success).toBe(false);
    expect(estimateChangeOrderDraftSchema.safeParse({
      ...draft, lines: [{ ...draft.lines[0], item: { unitPrice: "1.00" } }],
    }).success).toBe(false);
  });

  it("keeps staff notes and payment links out of the customer document", () => {
    expect(estimateChangeOrderDocumentSchema.parse(document)).toEqual(document);
    expect(estimateChangeOrderDocumentSchema.safeParse({ ...document, internalNotes: "Private" }).success).toBe(false);
    expect(estimateChangeOrderDocumentSchema.safeParse({ ...document, paymentLink: "https://example.test" }).success).toBe(false);
  });

  it("requires the displayed line and agreement deltas to reconcile", () => {
    expect(estimateChangeOrderDocumentSchema.safeParse({ ...document, deltaCents: -39_999 }).success).toBe(false);
    expect(estimateChangeOrderDocumentSchema.safeParse({
      ...document, lines: document.lines.map(line => ({ ...line, subtotalDeltaCents: -39_999 })),
    }).success).toBe(false);
    expect(estimateChangeOrderDocumentSchema.safeParse({
      ...document, lines: document.lines.map(line => ({ ...line, subtotalDeltaCents: 0.5 })),
    }).success).toBe(false);
  });

  it("allows a decision or a reasoned metadata correction bound to the shared order", () => {
    const fields = { workspaceId: lineId, estimateId: draft.basis.estimateId, orderId: lineId,
      submissionId: lineId, expectedVersion: 3, snapshotHash: "a".repeat(64), decisionDate: "2026-12-26", channel: "email", note: "" };
    const record = { ...fields, mode: "record", outcome: "accepted" };
    const correct = { ...fields, mode: "correct", previousDecisionId: lineId, reason: "Confirmed date" };
    expect(recordEstimateChangeOrderDecisionSchema.parse(record)).toEqual(record);
    expect(recordEstimateChangeOrderDecisionSchema.parse(correct)).toEqual(correct);
    for (const command of [
      { ...correct, outcome: "declined" }, { ...correct, reason: " " }, { ...correct, previousDecisionId: null },
      { ...record, acceptedTotalCents: 0 }, { ...record, snapshotHash: "wrong" }, { ...record, decisionDate: "2026-02-30" },
    ]) expect(recordEstimateChangeOrderDecisionSchema.safeParse(command).success).toBe(false);
  });
});
