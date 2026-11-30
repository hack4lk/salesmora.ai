import { describe, expect, it } from "vitest";
import {
  invoiceIssuanceContentSchema,
  invoicePublicTokenSchema,
  publicInvoiceReadSchema,
  invoicePreviewReadSchema,
} from "./invoice-issuance";
import { invoiceCustomerDecisionRequestSchema, invoiceStaffDecisionRequestSchema, invoiceStaffDecisionReviewSchema } from "./invoice-customer-response";

const token = "a".repeat(43);
const issuedContent = invoiceIssuanceContentSchema.parse({
  name: "Repair",
  business: {
    name: "Fixture business",
    address: "123 Main Street",
    phone: "555-0100",
    email: "billing@example.test",
    licenseLine: "",
    logoPath: null,
    requireServiceAddress: false,
  },
  recipientName: "Customer",
  recipientEmail: "customer@example.test",
  serviceAddress: "",
  issueDate: "2026-01-01",
  dueDate: "2026-02-01",
  preparedBy: "",
  scope: "Repair work",
  message: "",
  paymentTerms: "",
  termsNote: "",
  items: [{
    description: "Repair",
    quantity: "1",
    unitPrice: "100",
    taxable: false,
    included: false,
    unit: "",
  }],
  discount: { type: "none" },
  taxRate: "0",
});
const { requireServiceAddress, ...business } = issuedContent.business;
const content = { ...issuedContent, business };

const source = {
  state: "ready" as const,
  paymentStatus: "unpaid" as const,
  invoiceId: "00000000-0000-4000-8000-000000000001",
  snapshotHash: "a".repeat(64),
  customerResponse: { status: "awaiting" as const, respondedAt: null, reason: "" },
  paper: {
    number: "INV-0001",
    content,
    amounts: {
      lineAmountsCents: [10_000],
      subtotalCents: 10_000,
      discountCents: 0,
      taxCents: 0,
      totalCents: 10_000,
    },
  },
};

describe("public invoice contracts", () => {
  it("binds staff preview paper and logo paths to the invoice without allowing private fields", () => {
    const draft = { invoiceId: source.invoiceId, source: { state: "draft", content: {
      ...issuedContent, issueDate: "", dueDate: "", items: [],
    } } };
    expect(invoicePreviewReadSchema.safeParse(draft).success).toBe(true);
    expect(invoicePreviewReadSchema.safeParse({ ...draft, source: { ...draft.source,
      content: { ...draft.source.content, internalNotes: "Private" },
    } }).success).toBe(false);
    const fileId = "00000000-0000-4000-8000-000000000002";
    const withLogo = { ...draft, source: { ...draft.source, content: { ...draft.source.content,
      business: { ...issuedContent.business, logoPath: `/api/invoices/${source.invoiceId}/preview-logo/${fileId}` },
    } } };
    expect(invoicePreviewReadSchema.safeParse(withLogo).success).toBe(true);
    expect(invoicePreviewReadSchema.safeParse({ ...withLogo, invoiceId: fileId }).success).toBe(false);
    const issued = { invoiceId: source.invoiceId, source: { state: "issued", number: "INV-0001",
      content: { ...issuedContent, number: "INV-0001" }, amounts: source.paper.amounts } };
    expect(invoicePreviewReadSchema.safeParse(issued).success).toBe(true);
    expect(invoicePreviewReadSchema.safeParse({ ...issued, source: { ...issued.source, number: "INV-0002" } }).success).toBe(false);
  });
  it("keeps staff snapshot binding and reason validation strict and requires response attribution", () => {
    const input = { workspaceId: source.invoiceId, invoiceId: source.invoiceId, expectedSnapshotHash: source.snapshotHash,
      decision: "declined", reason: "  Wrong scope  " };
    expect(invoiceStaffDecisionRequestSchema.parse(input).reason).toBe("Wrong scope");
    expect(invoiceStaffDecisionRequestSchema.safeParse({ ...input, decision: "accepted" }).success).toBe(false);
    expect(invoiceStaffDecisionRequestSchema.safeParse({ ...input, actorId: "forged" }).success).toBe(false);
    const review = { invoiceId: source.invoiceId, snapshotHash: source.snapshotHash, canRecordResponse: false,
      customerResponse: { status: "accepted", respondedAt: "2026-11-29T00:00:00.000Z", reason: "" },
      recordedBy: { source: "staff", name: "Owner" } };
    expect(invoiceStaffDecisionReviewSchema.safeParse(review).success).toBe(true);
    expect(invoiceStaffDecisionReviewSchema.safeParse({ ...review, recordedBy: null }).success).toBe(false);
    expect(invoiceStaffDecisionReviewSchema.safeParse({ ...review, recordedBy: { source: "staff", name: "", actorId: "private" } }).success).toBe(false);
  });
  it("binds decisions to a snapshot and rejects invalid reasons and declined payment disclosures", () => {
    const input = { expectedSnapshotHash: source.snapshotHash, decision: "declined", reason: "  Wrong scope  " };
    expect(invoiceCustomerDecisionRequestSchema.parse(input).reason).toBe("Wrong scope");
    expect(invoiceCustomerDecisionRequestSchema.safeParse({ ...input, decision: "accepted" }).success).toBe(false);
    expect(invoiceCustomerDecisionRequestSchema.safeParse({ ...input, reason: "a".repeat(2001) }).success).toBe(false);
    expect(invoiceCustomerDecisionRequestSchema.safeParse({ ...input, invoiceId: source.invoiceId }).success).toBe(false);
    const declined = { ...source, customerResponse: { status: "declined", respondedAt: "2026-11-29T00:00:00.000Z", reason: "" } };
    expect(publicInvoiceReadSchema.safeParse(declined).success).toBe(true);
    expect(publicInvoiceReadSchema.safeParse({ ...declined,
      paper: { ...source.paper, content: { ...content, paymentLink: "https://example.test/pay" } },
    }).success).toBe(false);
  });
  it("accepts a frozen customer paper with its token-bound logo route", () => {
    expect(invoicePublicTokenSchema.safeParse(token).success).toBe(true);
    expect(requireServiceAddress).toBe(false);
    const parsed = publicInvoiceReadSchema.parse({
      ...source,
      paper: {
        ...source.paper,
        content: {
          ...content,
          business: {
            ...content.business,
            logoPath: `/api/public/invoices/${token}/logo`,
          },
        },
      },
    });
    expect(parsed.state).toBe("ready");
    if (parsed.state !== "ready") throw new Error("Expected a ready public invoice.");
    expect(parsed.paper.content.business).not.toHaveProperty("requireServiceAddress");
  });

  it("rejects malformed tokens, arbitrary logo paths, and inconsistent payment states", () => {
    expect(invoicePublicTokenSchema.safeParse(`${token}/extra`).success).toBe(false);
    expect(publicInvoiceReadSchema.safeParse({
      ...source,
      paper: {
        ...source.paper,
        content: {
          ...content,
          business: { ...content.business, logoPath: "/api/invoices/private/logo" },
        },
      },
    }).success).toBe(false);
    expect(publicInvoiceReadSchema.safeParse({ ...source, paymentStatus: "no-payment-required" }).success).toBe(false);
    expect(publicInvoiceReadSchema.safeParse({
      ...source,
      paymentStatus: "no-payment-required",
      paper: { ...source.paper, amounts: { ...source.paper.amounts, totalCents: 0 } },
    }).success).toBe(true);
  });
});
