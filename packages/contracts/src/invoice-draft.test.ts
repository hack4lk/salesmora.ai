import { describe, expect, it } from "vitest";
import { confirmInvoiceChangeOrderCoverageSchema } from "./invoice-change-order";
import { issueInvoiceSchema } from "./invoice-issuance";
import { createInvoiceDraftSchema, invoiceCreationContextSchema, invoiceCreationSeedSchema, invoiceDraftListResultSchema, invoiceDraftReadResultSchema, invoiceDraftResolutionResultSchema,
  invoiceDraftSaveResultSchema, invoiceDraftValuesSchema, pendingInvoiceSubmissionSchema,
  resolveInvoiceDraftCreationSchema, updateInvoiceDraftSchema, invoiceConversionCommandSchema,
  invoiceConversionResultSchema, invoiceConversionReviewSchema, pendingInvoiceRecoverySchema,
  invoiceListResultSchema } from "./invoice-draft";

const workspaceId = "a0d6b18b-6aec-4f7d-a0be-e0de8bf648b1";
const customerId = "11111111-1111-4111-8111-111111111111";
const invoiceId = "22222222-2222-4222-8222-222222222222";
const values = {
  details: { name: "Repair", recipientName: "", recipientEmail: "", serviceAddress: "", ownerId: "" },
  items: [],
  totals: { discount: { type: "none" }, taxRate: "0" },
  terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
  scope: "", internalNotes: "", paymentLink: "",
};

describe("invoice Draft contracts", () => {
  it("binds confirmed change order coverage to a draft version and accepted set", () => {
    const coverage = { workspaceId, invoiceId, submissionId: invoiceId, draftVersion: 2,
      acceptedSetVersion: "a".repeat(64), selections: { [customerId]: "included" } };
    expect(confirmInvoiceChangeOrderCoverageSchema.parse(coverage)).toEqual(coverage);
    for (const input of [
      { ...coverage, selections: { [customerId]: "after-issue" } }, { ...coverage, acceptedSetVersion: "stale" },
      { ...coverage, invoiceTotalCents: 0 }, { ...coverage, draftVersion: 0 },
    ]) expect(confirmInvoiceChangeOrderCoverageSchema.safeParse(input).success).toBe(false);
    const issue = { workspaceId, invoiceId, submissionId: invoiceId, expectedVersion: 2, reviewHash: "a".repeat(64) };
    expect(issueInvoiceSchema.parse(issue)).toEqual(issue);
    expect(issueInvoiceSchema.parse({ ...issue, coverageConfirmationId: invoiceId }).coverageConfirmationId).toBe(invoiceId);
    expect(issueInvoiceSchema.safeParse({ ...issue, selections: coverage.selections }).success).toBe(false);
  });

  it("accepts a customer Draft without items or dates and requires a version to update", () => {
    expect(createInvoiceDraftSchema.safeParse({
      workspaceId, submissionId: invoiceId, customerId, parentType: "customer", parentId: customerId, values,
    }).success).toBe(true);
    expect(updateInvoiceDraftSchema.safeParse({ workspaceId, invoiceId, expectedVersion: 1, values }).success).toBe(true);
    expect(updateInvoiceDraftSchema.safeParse({ workspaceId, invoiceId, expectedVersion: 0, values }).success).toBe(false);
    expect(updateInvoiceDraftSchema.safeParse({ workspaceId, invoiceId, values }).success).toBe(false);
  });

  it("requires a matching customer parent while allowing a separate work parent", () => {
    const input = { workspaceId, submissionId: invoiceId, customerId, parentType: "customer", parentId: invoiceId, values };
    expect(createInvoiceDraftSchema.safeParse(input).success).toBe(false);
    expect(createInvoiceDraftSchema.safeParse({ ...input, parentType: "job" }).success).toBe(true);
    expect(createInvoiceDraftSchema.safeParse({ ...input, parentType: "lead" }).success).toBe(true);
    expect(createInvoiceDraftSchema.safeParse({ ...input, customerId: undefined }).success).toBe(false);
  });

  it("rejects invalid dates, payment links, deposit and unrecognized fields", () => {
    expect(invoiceDraftValuesSchema.safeParse({ ...values, terms: { ...values.terms, dueDate: "2026-02-30" } }).success).toBe(false);
    expect(invoiceDraftValuesSchema.safeParse({ ...values, paymentLink: "http://example.test/pay" }).success).toBe(false);
    expect(invoiceDraftValuesSchema.safeParse({ ...values, terms: { ...values.terms, deposit: { type: "none" } } }).success).toBe(false);
    expect(invoiceDraftValuesSchema.safeParse({ ...values, number: "INV-1" }).success).toBe(false);
  });

  it("checks Draft response identities, versions and context state before rendering", () => {
    const saved = { id: invoiceId, version: 1, updatedAt: "2026-01-01T00:00:00.000Z" };
    const read = { ...saved, customerId, parentType: "customer", parentId: customerId, values, canEdit: true, contextState: "ready" };
    expect(invoiceDraftSaveResultSchema.safeParse(saved).success).toBe(true);
    expect(invoiceDraftReadResultSchema.safeParse(read).success).toBe(true);
    expect(invoiceDraftSaveResultSchema.safeParse({ ...saved, version: 0 }).success).toBe(false);
    expect(invoiceDraftReadResultSchema.safeParse({ ...read, contextState: "unknown" }).success).toBe(false);
    expect(invoiceDraftReadResultSchema.safeParse({ ...read, parentId: null }).success).toBe(false);
    expect(invoiceDraftReadResultSchema.safeParse({ ...read, parentId: invoiceId }).success).toBe(false);
    expect(invoiceDraftReadResultSchema.safeParse({ ...read, contextState: "changed" }).success).toBe(false);
  });

  it("binds recoverable submissions to an actor and strictly distinguishes resolution outcomes", () => {
    const input = { workspaceId, submissionId: invoiceId, customerId, parentType: "customer", parentId: customerId, values };
    expect(pendingInvoiceSubmissionSchema.safeParse({ version: 1, userId: "actor", input }).success).toBe(true);
    expect(pendingInvoiceSubmissionSchema.safeParse({ version: 2, userId: "actor", input }).success).toBe(false);
    expect(pendingInvoiceSubmissionSchema.safeParse({ version: 1, userId: "", input }).success).toBe(false);
    expect(resolveInvoiceDraftCreationSchema.safeParse({ ...input, parentId: invoiceId }).success).toBe(false);
    expect(invoiceDraftResolutionResultSchema.safeParse({ state: "created", invoiceId }).success).toBe(true);
    expect(invoiceDraftResolutionResultSchema.safeParse({ state: "cancelled" }).success).toBe(true);
    expect(invoiceDraftResolutionResultSchema.safeParse({ state: "cancelled", invoiceId }).success).toBe(false);
    expect(invoiceDraftResolutionResultSchema.safeParse({ state: "created" }).success).toBe(false);
  });

  it("binds conversion to reviewed customer, source versions and snapshot, with a distinct duplicate outcome", () => {
    const command = { workspaceId, submissionId: invoiceId, estimateId: invoiceId, expectedVersion: 1,
      snapshotHash: "a".repeat(64), customerId, expectedCustomerVersion: 1, parentType: "customer",
      parentId: customerId, expectedParentVersion: 1 };
    expect(invoiceConversionCommandSchema.safeParse(command).success).toBe(true);
    expect(pendingInvoiceRecoverySchema.safeParse({ version: 2, userId: "actor", input: command }).success).toBe(true);
    expect(pendingInvoiceRecoverySchema.safeParse({ version: 1, userId: "actor", input: command }).success).toBe(false);
    expect(pendingInvoiceRecoverySchema.safeParse({ version: 2, userId: "actor", input: { ...command, extra: true } }).success).toBe(false);
    expect(invoiceConversionCommandSchema.safeParse({ ...command, parentId: invoiceId }).success).toBe(false);
    expect(invoiceConversionCommandSchema.safeParse({ ...command, snapshotHash: "invalid" }).success).toBe(false);
    expect(invoiceConversionResultSchema.safeParse({ state: "duplicate" }).success).toBe(true);
    expect(invoiceConversionResultSchema.safeParse({ state: "duplicate", invoiceId }).success).toBe(false);
    const review = { workspaceId, estimateId: invoiceId, number: "EST-0001", revision: 1, name: "Repair",
      totalCents: 100, expectedVersion: 1, snapshotHash: command.snapshotHash, customer: { id: customerId, name: "Customer" },
      expectedCustomerVersion: 1, parentType: "customer", parentId: customerId, expectedParentVersion: 1,
      customerAssociationUnverified: true };
    expect(invoiceConversionReviewSchema.safeParse(review).success).toBe(true);
    expect(invoiceConversionReviewSchema.safeParse({ ...review, parentId: invoiceId }).success).toBe(false);
  });

  it("binds invoice creation seeds to the selected customer", () => {
    const selection = { workspaceId, customerId, parentType: "customer", parentId: customerId };
    const parent = { type: "customer", id: customerId, number: "C-0001", name: "Customer", status: "Active",
      service: "", customer: { id: customerId, name: "Customer" }, contactName: "Customer",
      recipientEmail: "", serviceAddress: "" };
    expect(invoiceCreationContextSchema.safeParse(selection).success).toBe(true);
    expect(invoiceCreationContextSchema.safeParse({ ...selection, parentId: invoiceId }).success).toBe(false);
    expect(invoiceCreationSeedSchema.safeParse({ workspaceId, customerId, parent, members: [] }).success).toBe(true);
    expect(invoiceCreationSeedSchema.safeParse({ workspaceId, customerId, parent: { ...parent, customer: null }, members: [] }).success).toBe(false);
    expect(invoiceCreationSeedSchema.safeParse({ workspaceId, customerId, parent: { ...parent, id: invoiceId }, members: [] }).success).toBe(false);
    expect(invoiceCreationSeedSchema.safeParse({ workspaceId, customerId: invoiceId, parent, members: [] }).success).toBe(false);
  });

  it("rejects malformed or oversized Draft list pages", () => {
    const query = { workspaceId, search: "", parent: "all", page: 1, pageSize: 25 };
    const row = { id: invoiceId, name: "Repair", customerName: null, parent: null,
      totalCents: null, updatedAt: "2026-01-01T00:00:00.000Z" };
    const result = { query, rows: [row], total: 1 };
    expect(invoiceDraftListResultSchema.safeParse(result).success).toBe(true);
    expect(invoiceDraftListResultSchema.safeParse({ ...result, total: 0 }).success).toBe(false);
    expect(invoiceDraftListResultSchema.safeParse({ ...result, rows: Array(26).fill(row), total: 26 }).success).toBe(false);
    expect(invoiceDraftListResultSchema.safeParse({ ...result, query: { ...query, pageSize: 1000 } }).success).toBe(false);
    expect(invoiceDraftListResultSchema.safeParse({ ...result, rows: [{ ...row, totalCents: -1 }] }).success).toBe(false);
    expect(invoiceDraftListResultSchema.safeParse({ ...result, rows: [{ ...row, internalNotes: "private" }] }).success).toBe(false);
  });

  it("binds invoice list rows to their payment and delivery views", () => {
    const query = { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "all" };
    const issued = { id: invoiceId, name: "Repair", customerName: "Customer", parent: null,
      status: "unpaid", number: "INV-0001", delivery: "sent", customerResponse: "awaiting", dueDate: "2026-12-01", totalCents: 100 };
    expect(invoiceListResultSchema.safeParse({ query, rows: [issued], total: 1 }).success).toBe(true);
    expect(invoiceListResultSchema.safeParse({
      query: { ...query, view: "unpaid" }, rows: [issued], total: 1,
    }).success).toBe(true);
    expect(invoiceListResultSchema.safeParse({
      query: { ...query, view: "sent" }, rows: [{ ...issued, delivery: "queued" }], total: 1,
    }).success).toBe(false);
    expect(invoiceListResultSchema.safeParse({
      query, rows: [{ ...issued, status: "paid", totalCents: 0 }], total: 1,
    }).success).toBe(false);
    expect(invoiceListResultSchema.safeParse({
      query, rows: [{ ...issued, internalNotes: "private" }], total: 1,
    }).success).toBe(false);
  });
});
