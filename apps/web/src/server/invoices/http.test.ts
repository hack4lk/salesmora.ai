import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), workspace: vi.fn(), create: vi.fn(), read: vi.fn(), update: vi.fn(), deleteDraft: vi.fn(), resolve: vi.fn(),
  intake: vi.fn(), seed: vi.fn(), editorContext: vi.fn(), list: vi.fn(), invoiceList: vi.fn(), database: {},
  conversionReview: vi.fn(), conversionSearch: vi.fn(), convert: vi.fn(), resolveConversion: vi.fn(),
  issuanceReview: vi.fn(), issue: vi.fn(), resolveIssuance: vi.fn(), issued: vi.fn(),
  deliveryRead: vi.fn(), queueDelivery: vi.fn(), createPublicLink: vi.fn(),
  reviewLogo: vi.fn(), issuedLogo: vi.fn(), storage: {},
}));
vi.mock("server-only", () => ({}));
vi.mock("../auth/session", () => ({ getSession: mocks.session }));
vi.mock("../workspaces/store", () => ({ database: () => mocks.database, findWorkspaceRecord: mocks.workspace }));
vi.mock("../authorization/permissions", () => ({ enabledPermissions: ["invoices.read", "invoices.create", "invoices.update", "invoices.send"] }));
vi.mock("@salesmora/data", async importOriginal => ({
  ...await importOriginal<typeof import("@salesmora/data")>(),
  createInvoiceDraft: mocks.create, readInvoiceDraft: mocks.read, updateInvoiceDraft: mocks.update, resolveInvoiceDraftCreation: mocks.resolve,
  deleteInvoiceDraft: mocks.deleteDraft,
  readInvoiceIntake: mocks.intake, readInvoiceCreationSeed: mocks.seed, readInvoiceDraftEditorContext: mocks.editorContext,
  readInvoiceDraftList: mocks.list,
  readInvoiceList: mocks.invoiceList,
  readInvoiceConversionReview: mocks.conversionReview, convertEstimateToInvoiceDraft: mocks.convert,
  resolveInvoiceConversion: mocks.resolveConversion, searchInvoiceConversionEstimates: mocks.conversionSearch,
  readInvoiceIssuanceReview: mocks.issuanceReview, issueInvoice: mocks.issue,
  resolveInvoiceIssuance: mocks.resolveIssuance, readIssuedInvoice: mocks.issued,
  readInvoiceDelivery: mocks.deliveryRead, createInvoiceDelivery: mocks.queueDelivery,
  createInvoicePublicLink: mocks.createPublicLink,
  readInvoiceIssuanceReviewLogo: mocks.reviewLogo, readIssuedInvoiceLogo: mocks.issuedLogo,
  createStorageAdapter: () => mocks.storage,
}));

import { GET as list, POST } from "../../app/api/invoices/route";
import { DELETE, GET, PATCH } from "../../app/api/invoices/[invoiceId]/route";
import { POST as resolve } from "../../app/api/invoices/creation-operations/[submissionId]/resolve/route";
import { GET as intake } from "../../app/api/invoices/intake/route";
import { GET as seed } from "../../app/api/invoices/creation-seed/route";
import { GET as editorContext } from "../../app/api/invoices/[invoiceId]/editor-context/route";
import { GET as conversionReview } from "../../app/api/invoices/conversion/[estimateId]/review/route";
import { POST as convert } from "../../app/api/invoices/conversion/route";
import { POST as resolveConversion } from "../../app/api/invoices/conversion-operations/[submissionId]/resolve/route";
import { GET as conversionSearch } from "../../app/api/invoices/conversion/search/route";
import { GET as issuanceReview } from "../../app/api/invoices/[invoiceId]/review/route";
import { POST as issue } from "../../app/api/invoices/[invoiceId]/issue/route";
import { POST as resolveIssuance } from "../../app/api/invoices/[invoiceId]/issuance-resolution/route";
import { GET as issuedRead } from "../../app/api/invoices/[invoiceId]/issued/route";
import { GET as deliveryRead, POST as queueDelivery } from "../../app/api/invoices/[invoiceId]/delivery/route";
import { POST as createPublicLink } from "../../app/api/invoices/[invoiceId]/public-link/route";
import { GET as reviewLogo } from "../../app/api/invoices/[invoiceId]/review-logo/route";
import { GET as issuedLogo } from "../../app/api/invoices/[invoiceId]/logo/route";
import { AuthorizationAccessError, InvoiceConversionConflictError, InvoiceDraftCancelledError, InvoiceDraftConflictError, InvoiceDraftContextError, InvoiceDraftValidationError, InvoiceIssuanceCancelledError, WorkspaceSuspendedError } from "@salesmora/data";

const workspaceId = "00000000-0000-4000-8000-000000000001";
const invoiceId = "00000000-0000-4000-8000-000000000002";
const customerId = "00000000-0000-4000-8000-000000000003";
const otherId = "00000000-0000-4000-8000-000000000004";
const identity = { userId: "signed-in-user", workspaceId };
const context = { params: Promise.resolve({ invoiceId }) };
const values = {
  details: { name: "Invoice", recipientName: "", recipientEmail: "", serviceAddress: "", ownerId: "" },
  items: [], totals: { discount: { type: "none" }, taxRate: "0" },
  terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
  scope: "", internalNotes: "Private", paymentLink: "",
};
const createInput = { submissionId: otherId, customerId, parentType: "customer", parentId: customerId, values };
const create = { ...createInput, actorId: identity.userId };
const update = { actorId: identity.userId, expectedVersion: 1, values };
const permissions = ["invoices.read", "invoices.create", "invoices.update", "invoices.send"];
const conversionInput = {
  submissionId: otherId, estimateId: invoiceId, expectedVersion: 1, snapshotHash: "a".repeat(64),
  customerId, expectedCustomerVersion: 1, parentType: "customer", parentId: customerId, expectedParentVersion: 1,
};
const conversionBody = { ...conversionInput, actorId: identity.userId };
const reviewContext = { params: Promise.resolve({ estimateId: invoiceId }) };
const conversionContext = { params: Promise.resolve({ submissionId: otherId }) };
const reviewValue = {
  workspaceId, estimateId: invoiceId, number: "EST-0001", revision: 1, name: "Estimate", totalCents: 500,
  expectedVersion: 1, snapshotHash: "a".repeat(64), customer: { id: customerId, name: "Customer" },
  expectedCustomerVersion: 1, parentType: "customer", parentId: customerId, expectedParentVersion: 1,
  customerAssociationUnverified: true,
};
const issueInput = { expectedVersion: 1, reviewHash: "a".repeat(64), submissionId: otherId };
const issueBody = { ...issueInput, actorId: identity.userId };
const issueResult = { invoiceId, number: "INV-0001", snapshotHash: "b".repeat(64), issuedAt: "2026-01-01T00:00:00.000Z" };
const issuanceReviewValue = { workspaceId, invoiceId, version: 1, issueDate: "2026-01-01", dueDate: "",
  canIssue: true, issues: ["Choose a due date."], paper: null, reviewHash: null };
const issuedValue = { invoiceId, snapshotHash: issueResult.snapshotHash, issuedAt: issueResult.issuedAt,
  paper: { formatVersion: 1, content: {
    number: "INV-0001", name: "Repair", business: { name: "Example", address: "Street", phone: "555-0100",
      email: "office@example.test", licenseLine: "", logoPath: null, requireServiceAddress: false },
    recipientName: "Customer", recipientEmail: "", serviceAddress: "", issueDate: "2026-01-01", dueDate: "2026-01-01",
    preparedBy: "", scope: "", message: "", paymentTerms: "", termsNote: "",
    items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false, unit: "" }],
    discount: { type: "none" }, taxRate: "0",
  }, amounts: { lineAmountsCents: [10000], subtotalCents: 10000, discountCents: 0, taxCents: 0, totalCents: 10000 } } };
const deliveryValue = {
  state: "ready",
  invoiceId,
  canSend: true,
  canCreateLink: true,
  deliveryAvailable: true,
  publicLinkPath: null,
  customerResponse: { status: "awaiting", respondedAt: null, reason: "" },
  recipientEmail: "recipient@example.test",
  delivery: {
    state: "queued",
    recipientEmail: "recipient@example.test",
    updatedAt: "2026-01-01T00:00:00.000Z",
    nextAttemptAt: "2026-01-01T00:00:05.000Z",
    failureMessage: null,
  },
};
const deliveryInput = {
  expectedSnapshotHash: "b".repeat(64),
  recipientEmail: "recipient@example.test",
  submissionId: otherId,
};
const deliveryBody = { ...deliveryInput, actorId: identity.userId };
const publicLinkToken = "A".repeat(43);
const publicLinkBody = { workspaceId, invoiceId };
function request(method: string, body?: unknown, url = `https://app.example.test/api/invoices/${invoiceId}`, origin = "https://app.example.test") {
  return new Request(url, { method, headers: { Origin: origin, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

beforeEach(() => {
  vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
  vi.clearAllMocks();
  mocks.session.mockResolvedValue({ user: { id: identity.userId } });
  mocks.workspace.mockResolvedValue({ id: workspaceId, suspendedAt: null });
  mocks.create.mockResolvedValue({ id: invoiceId, version: 1, updatedAt: "2026-01-01T00:00:00.000Z" });
  mocks.read.mockResolvedValue({ id: invoiceId, version: 1, values, canEdit: true });
  mocks.update.mockResolvedValue({ id: invoiceId, version: 2 });
  mocks.deleteDraft.mockResolvedValue({ id: invoiceId, deleted: true });
  mocks.resolve.mockResolvedValue({ state: "cancelled" });
  mocks.intake.mockResolvedValue([]);
  mocks.seed.mockResolvedValue({ workspaceId, customerId });
  mocks.editorContext.mockResolvedValue({ workspaceId, invoiceId, parent: null, members: [] });
  mocks.list.mockResolvedValue({ query: { workspaceId, search: "", parent: "all", page: 1, pageSize: 25 }, rows: [], total: 0 });
  mocks.invoiceList.mockResolvedValue({ query: { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "all" }, rows: [], total: 0 });
  mocks.conversionReview.mockResolvedValue(reviewValue);
  mocks.conversionSearch.mockResolvedValue([]);
  mocks.convert.mockResolvedValue({ state: "created", invoiceId });
  mocks.resolveConversion.mockResolvedValue({ state: "duplicate" });
  mocks.issuanceReview.mockResolvedValue(issuanceReviewValue);
  mocks.issue.mockResolvedValue(issueResult);
  mocks.resolveIssuance.mockResolvedValue({ state: "cancelled" });
  mocks.issued.mockResolvedValue(issuedValue);
  mocks.deliveryRead.mockResolvedValue(deliveryValue);
  mocks.queueDelivery.mockResolvedValue({ state: "queued", deliveryId: customerId });
  mocks.createPublicLink.mockResolvedValue({ state: "created", token: publicLinkToken, linkVersion: 1 });
  mocks.reviewLogo.mockResolvedValue(Buffer.from("webp"));
  mocks.issuedLogo.mockResolvedValue(Buffer.from("webp"));
});
afterEach(() => vi.unstubAllEnvs());

describe("invoice Draft HTTP boundary", () => {
  it("binds delivery reads and queue requests to the authenticated workspace and actor", async () => {
    const read = await deliveryRead(request("GET"), context);
    expect(await read.json()).toEqual(deliveryValue);
    expect(read.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.deliveryRead).toHaveBeenCalledWith(mocks.database, identity, permissions, { workspaceId, invoiceId });

    const queued = await queueDelivery(request("POST", deliveryBody), context);
    expect(await queued.json()).toEqual({ state: "queued", deliveryId: customerId });
    expect(queued.headers.get("vary")).toBe("Cookie");
    expect(mocks.queueDelivery).toHaveBeenCalledWith(mocks.database, identity, permissions,
      { ...deliveryInput, workspaceId, invoiceId });
  });
  it("rejects malformed or forged delivery requests before queueing", async () => {
    const invalidContext = { params: Promise.resolve({ invoiceId: "invalid" }) };
    expect((await deliveryRead(request("GET"), invalidContext)).status).toBe(404);
    expect((await queueDelivery(request("POST", deliveryBody), invalidContext)).status).toBe(404);
    for (const body of [
      { ...deliveryBody, actorId: "other" },
      { ...deliveryBody, workspaceId: otherId },
      { ...deliveryBody, invoiceId: otherId },
      { ...deliveryBody, expectedSnapshotHash: "invalid" },
      { ...deliveryBody, recipientEmail: "invalid" },
    ]) expect((await queueDelivery(request("POST", body), context)).status).toBe(422);
    expect((await queueDelivery(request("POST", deliveryBody, undefined, "https://evil.example"), context)).status).toBe(403);
    expect(mocks.queueDelivery).not.toHaveBeenCalled();
    mocks.queueDelivery.mockRejectedValueOnce(new InvoiceDraftConflictError());
    expect((await queueDelivery(request("POST", deliveryBody), context)).status).toBe(409);
    mocks.deliveryRead.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await deliveryRead(request("GET"), context)).status).toBe(404);
  });
  it("binds public-link creation to the authenticated workspace and returns only its path", async () => {
    const response = await createPublicLink(request("POST", publicLinkBody), context);
    expect(await response.json()).toEqual({ path: `/i/${publicLinkToken}` });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.createPublicLink).toHaveBeenCalledWith(
      mocks.database, identity, permissions, publicLinkBody,
    );

    expect((await createPublicLink(request("POST", { ...publicLinkBody, workspaceId: otherId }), context)).status).toBe(422);
    expect((await createPublicLink(request("POST", publicLinkBody, undefined, "https://evil.example"), context)).status).toBe(403);
    expect((await createPublicLink(request("POST", publicLinkBody), {
      params: Promise.resolve({ invoiceId: "invalid" }),
    })).status).toBe(404);
    expect(mocks.createPublicLink).toHaveBeenCalledOnce();
  });
  it("binds review, issuance, recovery and issued reads to the authenticated workspace and route", async () => {
    const review = await issuanceReview(request("GET"), context);
    expect(await review.json()).toEqual(issuanceReviewValue);
    expect(review.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.issuanceReview).toHaveBeenCalledWith(mocks.database, identity, permissions, { workspaceId, invoiceId });
    const result = await issue(request("POST", issueBody), context);
    expect(await result.json()).toEqual(issueResult);
    expect(result.headers.get("vary")).toBe("Cookie");
    expect(mocks.issue).toHaveBeenCalledWith(mocks.database, identity, permissions, { ...issueInput, workspaceId, invoiceId });
    expect(await (await resolveIssuance(request("POST", issueBody), context)).json()).toEqual({ state: "cancelled" });
    expect(mocks.resolveIssuance).toHaveBeenCalledWith(mocks.database, identity, permissions, { ...issueInput, workspaceId, invoiceId });
    mocks.resolveIssuance.mockResolvedValueOnce({ state: "issued", result: issueResult });
    expect(await (await resolveIssuance(request("POST", issueBody), context)).json()).toEqual({ state: "issued", result: issueResult });
    expect(await (await issuedRead(request("GET"), context)).json()).toEqual(issuedValue);
    expect(mocks.issued).toHaveBeenCalledWith(mocks.database, identity, permissions, { workspaceId, invoiceId });
  });
  it("rejects malformed or forged issuance requests and maps recovery errors", async () => {
    const invalidContext = { params: Promise.resolve({ invoiceId: "invalid" }) };
    expect((await issuanceReview(request("GET"), invalidContext)).status).toBe(404);
    expect((await issuedRead(request("GET"), invalidContext)).status).toBe(404);
    for (const handler of [issue, resolveIssuance]) {
      expect((await handler(request("POST", issueBody), invalidContext)).status).toBe(404);
      expect((await handler(request("POST", { ...issueBody, actorId: "other" }), context)).status).toBe(422);
      expect((await handler(request("POST", { ...issueBody, workspaceId: otherId }), context)).status).toBe(422);
      expect((await handler(request("POST", { ...issueBody, invoiceId: otherId }), context)).status).toBe(422);
      expect((await handler(request("POST", { ...issueBody, reviewHash: "bad" }), context)).status).toBe(422);
      expect((await handler(request("POST", issueBody, undefined, "https://evil.example"), context)).status).toBe(403);
    }
    expect(mocks.issue).not.toHaveBeenCalled();
    expect(mocks.resolveIssuance).not.toHaveBeenCalled();
    mocks.issue.mockRejectedValueOnce(new InvoiceIssuanceCancelledError());
    const cancelled = await issue(request("POST", issueBody), context);
    expect(cancelled.status).toBe(409);
    expect((await cancelled.json()).code).toBe("cancelled");
    mocks.resolveIssuance.mockRejectedValueOnce(new InvoiceDraftConflictError());
    expect((await resolveIssuance(request("POST", issueBody), context)).status).toBe(409);
    mocks.resolveIssuance.mockResolvedValueOnce({ state: "issued" });
    await expect(resolveIssuance(request("POST", issueBody), context)).rejects.toThrow();
    mocks.issued.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await issuedRead(request("GET"), context)).status).toBe(404);
  });
  it("serves only authorized and review-bound logos without caching", async () => {
    const url = `https://app.example.test/api/invoices/${invoiceId}/review-logo`;
    const response = await reviewLogo(request("GET", undefined, `${url}?version=1&reviewHash=${issueInput.reviewHash}`), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("webp");
    expect(mocks.reviewLogo).toHaveBeenCalledWith(mocks.database, mocks.storage, identity, permissions,
      { workspaceId, invoiceId, version: 1, reviewHash: issueInput.reviewHash });
    const issued = await issuedLogo(request("GET"), context);
    expect(await issued.text()).toBe("webp");
    expect(mocks.issuedLogo).toHaveBeenCalledWith(mocks.database, mocks.storage, identity, permissions, { workspaceId, invoiceId });
    for (const query of ["", `?version=1&version=2&reviewHash=${issueInput.reviewHash}`,
      `?version=01&reviewHash=${issueInput.reviewHash}`, "?version=1&reviewHash=bad"]) {
      expect((await reviewLogo(request("GET", undefined, `${url}${query}`), context)).status).toBe(404);
    }
    mocks.reviewLogo.mockRejectedValueOnce(new InvoiceDraftConflictError());
    expect((await reviewLogo(request("GET", undefined, `${url}?version=1&reviewHash=${issueInput.reviewHash}`), context)).status).toBe(409);
    mocks.issuedLogo.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await issuedLogo(request("GET"), context)).status).toBe(404);
  });
  it("binds and validates bounded conversion searches", async () => {
    const url = "https://app.example.test/api/invoices/conversion/search";
    const response = await conversionSearch(request("GET", undefined, `${url}?q=repair&customerId=${customerId}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.conversionSearch).toHaveBeenCalledWith(mocks.database, identity, permissions,
      { workspaceId, q: "repair", customerId });
    expect((await conversionSearch(request("GET", undefined, `${url}?workspace=${otherId}`))).status).toBe(400);
    expect((await conversionSearch(request("GET", undefined, `${url}?q=${"x".repeat(201)}`))).status).toBe(422);
    expect((await conversionSearch(request("GET", undefined, `${url}?customerId=invalid`))).status).toBe(422);
    mocks.conversionSearch.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await conversionSearch(request("GET", undefined, url))).status).toBe(404);
  });
  it("binds conversion review and commands to the authenticated workspace and actor", async () => {
    const review = await conversionReview(request("GET"), reviewContext);
    expect(review.status).toBe(200);
    expect(review.headers.get("cache-control")).toBe("private, no-store");
    expect(await review.json()).toEqual(reviewValue);
    expect(mocks.conversionReview).toHaveBeenCalledWith(mocks.database, identity, permissions,
      { workspaceId, estimateId: invoiceId }, { includeExistingInvoice: true });
    const created = await convert(request("POST", conversionBody));
    expect(created.status).toBe(200);
    expect(created.headers.get("cache-control")).toBe("private, no-store");
    expect(await created.json()).toEqual({ state: "created", invoiceId });
    expect(mocks.convert).toHaveBeenCalledWith(mocks.database, identity, permissions, { ...conversionInput, workspaceId });
    const recovered = await resolveConversion(request("POST", conversionBody), conversionContext);
    expect(await recovered.json()).toEqual({ state: "duplicate" });
    expect(mocks.resolveConversion).toHaveBeenCalledWith(mocks.database, identity, permissions, { ...conversionInput, workspaceId });
    mocks.resolveConversion.mockResolvedValueOnce({ state: "cancelled" });
    expect(await (await resolveConversion(request("POST", conversionBody), conversionContext)).json()).toEqual({ state: "cancelled" });
  });
  it("rejects conversion identity, route, request and origin mismatches", async () => {
    expect((await conversionReview(request("GET"), { params: Promise.resolve({ estimateId: "invalid" }) })).status).toBe(404);
    expect((await conversionReview(request("GET", undefined, `https://app.example.test/api/invoices?workspace=${otherId}`), reviewContext)).status).toBe(400);
    expect((await convert(request("POST", { ...conversionBody, actorId: "another-user" }))).status).toBe(422);
    expect((await convert(request("POST", { ...conversionBody, workspaceId: otherId }))).status).toBe(422);
    expect((await convert(request("POST", { ...conversionBody, snapshotHash: "bad" }))).status).toBe(422);
    expect((await convert(request("POST", { ...conversionBody, extra: true }))).status).toBe(422);
    expect((await convert(request("POST", conversionBody, undefined, "https://evil.example"))).status).toBe(403);
    expect((await resolveConversion(request("POST", conversionBody), { params: Promise.resolve({ submissionId: "invalid" }) })).status).toBe(404);
    expect((await resolveConversion(request("POST", conversionBody), { params: Promise.resolve({ submissionId: invoiceId }) })).status).toBe(422);
    expect((await resolveConversion(request("POST", { ...conversionBody, actorId: "another-user" }), conversionContext)).status).toBe(422);
    expect(mocks.conversionReview).not.toHaveBeenCalled();
    expect(mocks.convert).not.toHaveBeenCalled();
    expect(mocks.resolveConversion).not.toHaveBeenCalled();
  });
  it("maps conversion denials and stale review conflicts and rejects malformed results", async () => {
    mocks.conversionReview.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await conversionReview(request("GET"), reviewContext)).status).toBe(404);
    mocks.convert.mockRejectedValueOnce(new InvoiceConversionConflictError());
    const stale = await convert(request("POST", conversionBody));
    expect(stale.status).toBe(409);
    expect((await stale.json()).code).toBe("conflict");
    mocks.resolveConversion.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await resolveConversion(request("POST", conversionBody), conversionContext)).status).toBe(404);
    mocks.convert.mockResolvedValueOnce({ state: "duplicate", invoiceId });
    await expect(convert(request("POST", conversionBody))).rejects.toThrow();
  });
  it("binds and validates bounded list queries", async () => {
    const url = "https://app.example.test/api/invoices";
    const response = await list(request("GET", undefined, `${url}?search=repair&parent=job&page=2&pageSize=50`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.list).toHaveBeenCalledWith(mocks.database, identity, permissions,
      { workspaceId, search: "repair", parent: "job", page: 2, pageSize: 50 });
    expect((await list(request("GET", undefined, `${url}?workspace=${otherId}`))).status).toBe(400);
    expect((await list(request("GET", undefined, `${url}?pageSize=1000`))).status).toBe(422);
    expect((await list(request("GET", undefined, `${url}?page=0`))).status).toBe(422);
    expect((await list(request("GET", undefined, `${url}?parent=unknown`))).status).toBe(422);
    mocks.list.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await list(request("GET", undefined, url))).status).toBe(404);
  });
  it("binds tabbed invoice queries to the authorized listing service", async () => {
    const url = "https://app.example.test/api/invoices";
    const response = await list(request("GET", undefined, `${url}?view=unpaid&search=INV-0001&parent=job&page=2&pageSize=50`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.invoiceList).toHaveBeenCalledWith(mocks.database, identity, permissions,
      { workspaceId, search: "INV-0001", parent: "job", page: 2, pageSize: 50, view: "unpaid" });
    expect((await list(request("GET", undefined, `${url}?view=unknown`))).status).toBe(422);
    expect((await list(request("GET", undefined, `${url}?view=all&view=sent`))).status).toBe(422);
    expect((await list(request("GET", undefined, `${url}?view=sent&workspace=${otherId}`))).status).toBe(400);
    mocks.invoiceList.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await list(request("GET", undefined, `${url}?view=all`))).status).toBe(404);
  });
  it("uses the authenticated user's default workspace for creation, read and update", async () => {
    const created = await POST(request("POST", create));
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("private, no-store");
    expect(created.headers.get("vary")).toBe("Cookie");
    expect(mocks.workspace).toHaveBeenCalledWith(identity.userId);
    expect(mocks.create).toHaveBeenCalledWith(mocks.database, identity, permissions, { ...createInput, workspaceId });
    expect((await GET(request("GET"), context)).status).toBe(200);
    expect(mocks.read).toHaveBeenCalledWith(mocks.database, identity, permissions, { workspaceId, invoiceId });
    expect((await PATCH(request("PATCH", update), context)).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith(mocks.database, identity, permissions, { expectedVersion: 1, values, workspaceId, invoiceId });
  });
  it("does not accept another workspace or invoice identifier from the caller", async () => {
    expect((await GET(request("GET", undefined, `https://app.example.test/api/invoices/${invoiceId}?workspace=${otherId}`), context)).status).toBe(400);
    expect((await POST(request("POST", { ...create, workspaceId: otherId }))).status).toBe(422);
    expect((await POST(request("POST", { ...create, actorId: "another-user" }))).status).toBe(422);
    expect((await PATCH(request("PATCH", { ...update, invoiceId: otherId }), context)).status).toBe(422);
    expect((await PATCH(request("PATCH", { ...update, actorId: "another-user" }), context)).status).toBe(422);
    expect((await PATCH(request("PATCH", { expectedVersion: 1, values }), context)).status).toBe(422);
    expect((await GET(request("GET"), { params: Promise.resolve({ invoiceId: "invalid" }) })).status).toBe(404);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("binds invoice draft deletion to the authenticated actor and reviewed draft version", async () => {
    const body = { actorId: identity.userId, expectedVersion: 1 };
    expect((await DELETE(request("DELETE", { ...body, invoiceId: otherId }), context)).status).toBe(422);
    expect((await DELETE(request("DELETE", { ...body, actorId: "another-user" }), context)).status).toBe(422);
    expect((await DELETE(request("DELETE", { ...body, expectedVersion: 0 }), context)).status).toBe(422);
    expect(mocks.deleteDraft).not.toHaveBeenCalled();
    const response = await DELETE(request("DELETE", body), context);
    expect(await response.json()).toEqual({ id: invoiceId, deleted: true });
    expect(mocks.deleteDraft).toHaveBeenCalledWith(mocks.database, identity, permissions, { workspaceId, invoiceId, expectedVersion: 1 });
  });
  it("rejects cross-origin writes, unauthenticated users and unavailable workspaces", async () => {
    expect((await POST(request("POST", create, undefined, "https://evil.example"))).status).toBe(403);
    mocks.session.mockResolvedValue(null);
    expect((await POST(request("POST", create))).status).toBe(401);
    mocks.session.mockResolvedValue({ user: { id: identity.userId } });
    mocks.workspace.mockResolvedValue(null);
    expect((await POST(request("POST", create))).status).toBe(404);
    mocks.workspace.mockResolvedValue({ id: workspaceId, suspendedAt: new Date() });
    expect((await POST(request("POST", create))).status).toBe(423);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("rejects malformed, oversized and invalid bodies before invoking the service", async () => {
    const malformed = new Request("https://app.example.test/api/invoices", { method: "POST", headers: { Origin: "https://app.example.test" }, body: "{" });
    expect((await POST(malformed)).status).toBe(400);
    expect((await POST(request("POST", { ...create, extra: "x".repeat(1_000_001) }))).status).toBe(413);
    expect((await POST(request("POST", { ...create, customerId: otherId }))).status).toBe(422);
    expect((await PATCH(request("PATCH", { ...update, expectedVersion: 0 }), context)).status).toBe(422);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("maps service denials, conflicts and validation errors without exposing unexpected errors", async () => {
    mocks.update.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await PATCH(request("PATCH", update), context)).status).toBe(404);
    mocks.update.mockRejectedValueOnce(new WorkspaceSuspendedError());
    expect((await PATCH(request("PATCH", update), context)).status).toBe(423);
    mocks.update.mockRejectedValueOnce(new InvoiceDraftConflictError());
    const conflict = await PATCH(request("PATCH", update), context);
    expect(conflict.status).toBe(409); expect((await conflict.json()).code).toBe("conflict");
    mocks.create.mockRejectedValueOnce(new InvoiceDraftCancelledError());
    const cancelled = await POST(request("POST", create));
    expect(cancelled.status).toBe(409); expect((await cancelled.json()).code).toBe("cancelled");
    mocks.update.mockRejectedValueOnce(new InvoiceDraftContextError());
    const stale = await PATCH(request("PATCH", update), context);
    expect(stale.status).toBe(409); expect((await stale.json()).code).toBe("stale_context");
    mocks.update.mockRejectedValueOnce(new InvoiceDraftValidationError("Correct the amounts."));
    expect((await PATCH(request("PATCH", update), context)).status).toBe(422);
    mocks.update.mockRejectedValueOnce(new Error("database failure"));
    await expect(PATCH(request("PATCH", update), context)).rejects.toThrow("database failure");
  });
  it("binds resolution to the default workspace, original submission and authenticated user", async () => {
    const route = { params: Promise.resolve({ submissionId: create.submissionId }) };
    const response = await resolve(request("POST", create), route);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: "cancelled" });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.resolve).toHaveBeenCalledWith(mocks.database, identity, permissions, { ...createInput, workspaceId });
    expect((await resolve(request("POST", create), { params: Promise.resolve({ submissionId: invoiceId }) })).status).toBe(422);
    expect((await resolve(request("POST", { ...create, workspaceId: otherId }), route)).status).toBe(422);
    expect((await resolve(request("POST", { ...create, actorId: "another-user" }), route)).status).toBe(422);
    expect((await resolve(request("POST", create, undefined, "https://evil.example"), route)).status).toBe(403);
    expect(mocks.resolve).toHaveBeenCalledTimes(1);
  });
  it("binds intake and creation seed to the default workspace and validates selection", async () => {
    const search = await intake(request("GET", undefined, "https://app.example.test/api/invoices/intake?kind=customer&q=repair"));
    expect(search.status).toBe(200);
    expect(search.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.intake).toHaveBeenCalledWith(mocks.database, identity, permissions,
      { workspaceId, kind: "customer", q: "repair" });
    const url = `https://app.example.test/api/invoices/creation-seed?customerId=${customerId}&parentType=customer&parentId=${customerId}`;
    expect((await seed(request("GET", undefined, url))).status).toBe(200);
    expect(mocks.seed).toHaveBeenCalledWith(mocks.database, identity, permissions,
      { workspaceId, customerId, parentType: "customer", parentId: customerId });
    expect((await intake(request("GET", undefined, "https://app.example.test/api/invoices/intake?kind=invoice"))).status).toBe(422);
    expect((await seed(request("GET", undefined, url.replace(`parentId=${customerId}`, `parentId=${otherId}`)))).status).toBe(422);
    expect((await seed(request("GET", undefined, `${url}&workspace=${otherId}`))).status).toBe(400);
    mocks.seed.mockRejectedValueOnce(new InvoiceDraftContextError());
    const stale = await seed(request("GET", undefined, url));
    expect(stale.status).toBe(409);
    expect((await stale.json()).code).toBe("stale_context");
    mocks.intake.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await intake(request("GET", undefined, "https://app.example.test/api/invoices/intake?kind=job"))).status).toBe(404);
  });
  it("binds recovered Draft context to the authenticated workspace and invoice", async () => {
    const url = `https://app.example.test/api/invoices/${invoiceId}/editor-context`;
    const response = await editorContext(request("GET", undefined, url), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.editorContext).toHaveBeenCalledWith(mocks.database, identity, permissions, { workspaceId, invoiceId });
    expect((await editorContext(request("GET", undefined, `${url}?workspace=${otherId}`), context)).status).toBe(400);
    expect((await editorContext(request("GET", undefined, url), { params: Promise.resolve({ invoiceId: "invalid" }) })).status).toBe(404);
    mocks.editorContext.mockRejectedValueOnce(new AuthorizationAccessError());
    expect((await editorContext(request("GET", undefined, url), context)).status).toBe(404);
    expect(mocks.editorContext).toHaveBeenCalledTimes(2);
  });
});
