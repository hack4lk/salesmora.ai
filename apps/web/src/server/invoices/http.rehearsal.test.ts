import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chromium, type Page, type Route } from "@playwright/test";

const mocks = vi.hoisted(() => ({
  session: vi.fn(), workspace: vi.fn(),
  db: undefined as ReturnType<typeof import("@salesmora/data").createDatabase> | undefined,
  permissions: [] as import("@salesmora/contracts").PermissionId[],
}));
vi.mock("server-only", () => ({}));
vi.mock("../auth/session", () => ({ getSession: mocks.session }));
vi.mock("../workspaces/store", () => ({ database: () => mocks.db, findWorkspaceRecord: mocks.workspace }));
vi.mock("../authorization/permissions", () => ({ enabledPermissions: mocks.permissions }));

import {
  createDatabase, createInvoiceDraft, initializeWorkspacePolicy, processAccountDeletions,
  requestAccountDeletion, resolveInvoiceDraftCreation, resolveInvoiceIssuance,
  createInvoicePublicLink, issueInvoice, readInvoiceIssuanceReview,
} from "@salesmora/data";
import { migrateFreshBaseline } from "@salesmora/data/baseline-runner";
import { estimateFrozenSnapshotSchema, permissionIds, type EstimateSnapshotPaperContent } from "@salesmora/contracts";
import { estimateSharingAmounts } from "@salesmora/domain";
import { GET as list, POST } from "../../app/api/invoices/route";
import { GET, PATCH } from "../../app/api/invoices/[invoiceId]/route";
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
import { GET as paymentRead } from "../../app/api/invoices/[invoiceId]/payment/route";
import { POST as paymentMutation } from "../../app/api/invoices/[invoiceId]/payment/route";
import { GET as voidRead, POST as voidMutation } from "../../app/api/invoices/[invoiceId]/void/route";
import { POST as resolveIssuance } from "../../app/api/invoices/[invoiceId]/issuance-resolution/route";
import { GET as issuedRead } from "../../app/api/invoices/[invoiceId]/issued/route";
import { GET as publicInvoiceRead } from "../../app/api/public/invoices/[token]/route";
import { POST as publicInvoiceResponse } from "../../app/api/public/invoices/[token]/response/route";
import { GET as deliveryRead } from "../../app/api/invoices/[invoiceId]/delivery/route";
import { GET as responseRead, POST as responseMutation } from "../../app/api/invoices/[invoiceId]/response/route";
import { POST as publicLinkMutation } from "../../app/api/invoices/[invoiceId]/public-link/route";

const env = fileURLToPath(new URL("../../../../../.env.local", import.meta.url));
const databaseName = `invoice_http_${randomUUID().replaceAll("-", "")}_test`;
let ownerDb: ReturnType<typeof createDatabase> | undefined;
const workspaceId = "00000000-0000-4000-8000-000000000004";
const customerId = "00000000-0000-4000-8000-000000000001";
const ownerId = "storybook-invoice-rehearsal-owner", fieldId = randomUUID();
let created = false;
function request(method: string, body?: unknown) {
  return new Request("https://app.example.test/api/invoices", { method,
    headers: { Origin: "https://app.example.test", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
const values = {
  details: { name: "Invoice", recipientName: "", recipientEmail: "", serviceAddress: "", ownerId: "" },
  items: [], totals: { discount: { type: "none" }, taxRate: "0" },
  terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "" },
  scope: "", internalNotes: "Private", paymentLink: "",
};

describe.skipIf(process.env.INVOICE_HTTP_REHEARSAL !== "1")("invoice HTTP and service integration", () => {
beforeAll(async () => {
  if (existsSync(env)) process.loadEnvFile(env);
  const connection = process.env.TEST_DATABASE_URL;
  if (!connection || connection === process.env.DATABASE_URL ||
      !new URL(connection).pathname.endsWith("_test") ||
      !["localhost", "127.0.0.1"].includes(new URL(connection).hostname)) {
    throw new Error("A separate local TEST_DATABASE_URL ending in _test is required.");
  }
  ownerDb = createDatabase(connection);
  const url = new URL(connection); url.pathname = `/${databaseName}`;
  vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
  await ownerDb.raw("CREATE DATABASE ??", [databaseName]);
  created = true;
  mocks.db = createDatabase(url.toString());
  await migrateFreshBaseline(mocks.db);
  for (const id of [ownerId, fieldId]) await mocks.db("users").insert({
    id, name: "Invoice API fixture", email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date(),
    termsVersion: "test", termsAcceptedAt: new Date(),
  });
  await mocks.db.transaction(async trx => {
    await trx("workspaces").insert({ id: workspaceId, ownerId, businessName: "Invoice API fixture",
      businessType: "test", postalCode: "", serviceRange: "" });
    await trx("workspaceMemberships").insert([{ workspaceId, userId: ownerId, role: "owner" },
      { workspaceId, userId: fieldId, role: "field" }]);
    await initializeWorkspacePolicy(trx, { workspaceId, userId: ownerId });
  });
  await mocks.db("customers").insert({ id: customerId, workspaceId, name: "Customer fixture", type: "person",
    companyName: "", email: "", phone: "", location: "", internalNotes: "" });
  mocks.workspace.mockResolvedValue({ id: workspaceId, suspendedAt: null });
  mocks.session.mockResolvedValue({ user: { id: ownerId } });
  mocks.permissions.push(...permissionIds);
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await mocks.db?.destroy();
  if (created && ownerDb) await ownerDb.raw("DROP DATABASE ??", [databaseName]);
  await ownerDb?.destroy();
}, 120_000);

  it("records staff responses through authenticated, snapshot-bound HTTP without paying or sending", async () => {
    mocks.session.mockResolvedValue({ user: { id: ownerId } });
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    await mocks.db!("workspaceEstimateSettings").insert({
      workspaceId, businessName: "Business", address: "Street", phone: "123",
      replyToEmail: "business@example.test", requireServiceAddress: false,
    }).onConflict("workspaceId").merge();
    const invoice = await createInvoiceDraft(mocks.db!, { workspaceId, userId: ownerId }, permissionIds, {
      workspaceId, customerId, parentType: "customer", parentId: customerId, submissionId: randomUUID(),
      values: { ...values, details: { ...values.details, name: "Staff response", recipientName: "Customer", ownerId },
        items: [{ description: "Service", quantity: "1", unitPrice: "100", taxable: false, included: false }],
        terms: { ...values.terms, dueDate: "9999-12-31" } },
    });
    const query = { workspaceId, invoiceId: invoice.id };
    const review = await readInvoiceIssuanceReview(mocks.db!, { workspaceId, userId: ownerId }, permissionIds, query);
    const issued = await issueInvoice(mocks.db!, { workspaceId, userId: ownerId }, permissionIds, {
      ...query, expectedVersion: review.version, reviewHash: review.reviewHash, submissionId: randomUUID(),
    });
    const context = { params: Promise.resolve({ invoiceId: invoice.id }) };
    const input = { ...query, actorId: ownerId, expectedSnapshotHash: issued.snapshotHash, decision: "declined", reason: "  Wrong scope  " };
    expect((await responseRead(request("GET"), context)).status).toBe(200);
    expect((await responseMutation(request("POST", { ...input, actorId: fieldId }), context)).status).toBe(422);
    expect((await responseMutation(request("POST", { ...input, workspaceId: randomUUID() }), context)).status).toBe(422);
    expect((await responseMutation(request("POST", { ...input, expectedSnapshotHash: "0".repeat(64) }), context)).status).toBe(409);
    mocks.session.mockResolvedValue({ user: { id: fieldId } });
    expect((await responseMutation(request("POST", { ...input, actorId: fieldId }), context)).status).toBe(404);
    mocks.session.mockResolvedValue({ user: { id: ownerId } });
    const saved = await responseMutation(request("POST", input), context);
    expect(saved.status).toBe(200);
    const result = await saved.json();
    expect(result).toMatchObject({ invoiceId: invoice.id, canRecordResponse: false,
      customerResponse: { status: "declined", reason: "Wrong scope" }, recordedBy: { source: "staff", name: "Invoice API fixture" } });
    expect(await (await responseMutation(request("POST", input), context)).json()).toEqual(result);
    expect(await (await responseRead(request("GET"), context)).json()).toEqual(result);
    expect((await responseMutation(request("POST", { ...input, decision: "accepted", reason: "" }), context)).status).toBe(409);
    expect(await mocks.db!("invoicePaymentEvents").where(query).first()).toBeUndefined();
    expect(await mocks.db!("invoiceDeliveries").where(query).first()).toBeUndefined();
    expect(await mocks.db!("invoiceVoids").where(query).first()).toBeUndefined();
  });

  it("reviews and converts accepted estimates with recoverable, actor-bound HTTP outcomes", async () => {
    const estimateId = randomUUID(), snapshotId = randomUUID();
    const [row] = await mocks.db!("estimates").insert({
      id: estimateId, workspaceId, name: "Accepted work", status: "accepted", version: 2,
      acceptedTotalCents: 10000, parentType: "customer", customerId,
    }).returning<{ estimateNumber: number; revision: number }[]>(["estimateNumber", "revision"]);
    const content: EstimateSnapshotPaperContent = {
      number: `EST-${String(row.estimateNumber).padStart(4, "0")}`, revision: row.revision, name: "Accepted work",
      business: { name: "Business", address: "Street", phone: "123", email: "business@example.test",
        licenseLine: "", logoPath: null, requireServiceAddress: true },
      recipientName: "Frozen recipient", recipientEmail: "recipient@example.test", serviceAddress: "Frozen address",
      estimateDate: "2026-01-01", validUntil: "2026-12-30", preparedBy: "Someone",
      relatedRecord: "Original source", scope: "Frozen scope", message: "Frozen message", paymentTerms: "Net 30",
      termsNote: "Frozen terms", items: [{ description: "Repair", quantity: "2", unitPrice: "50",
        taxable: false, included: false, unit: "hours" }], discount: { type: "none" }, taxRate: "0",
      deposit: { type: "amount", value: "25" }, paymentLink: "https://example.test/estimate",
    };
    const snapshot = estimateFrozenSnapshotSchema.parse({ formatVersion: 1, content, amounts: estimateSharingAmounts(content) });
    const snapshotHash = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
    await mocks.db!("estimate_snapshots").insert({ id: snapshotId, workspaceId, estimateId,
      content: JSON.stringify(snapshot), contentHash: snapshotHash });
    await mocks.db!("estimate_decisions").insert({ id: randomUUID(), workspaceId, estimateId, snapshotId,
      estimateVersion: 2, outcome: "accepted", decisionDate: "2026-01-02", channel: "email",
      note: "", snapshotTotalCents: 10000, actorId: ownerId });
    const searchUrl = "https://app.example.test/api/invoices/conversion/search";
    let search = await conversionSearch(new Request(`${searchUrl}?q=Accepted`));
    expect(search.status).toBe(200);
    expect(await search.json()).toEqual([expect.objectContaining({ id: estimateId, totalCents: 10000,
      customer: expect.objectContaining({ id: customerId }) })]);
    expect(await (await conversionSearch(new Request(`${searchUrl}?customerId=${randomUUID()}`))).json()).toEqual([]);
    const leadId = randomUUID(), leadEstimateId = randomUUID(), leadSnapshotId = randomUUID();
    await mocks.db!("leads").insert({ id: leadId, workspaceId, customerId, createdBy: ownerId,
      submissionId: randomUUID(), submissionHash: "fixture", name: "Conversion search lead", email: "", phone: "", service: "",
      address: "", details: "", notes: "", source: "other", stage: "new" });
    const [leadRow] = await mocks.db!("estimates").insert({ id: leadEstimateId, workspaceId, name: "Lead work",
      status: "accepted", version: 2, acceptedTotalCents: 10000, parentType: "lead", leadId, customerId: null,
    }).returning<{ estimateNumber: number; revision: number }[]>(["estimateNumber", "revision"]);
    const leadSnapshot = estimateFrozenSnapshotSchema.parse({ ...snapshot,
      content: { ...content, number: `EST-${String(leadRow.estimateNumber).padStart(4, "0")}`,
        revision: leadRow.revision, name: "Lead work" } });
    await mocks.db!("estimate_snapshots").insert({ id: leadSnapshotId, workspaceId, estimateId: leadEstimateId,
      content: JSON.stringify(leadSnapshot), contentHash: createHash("sha256").update(JSON.stringify(leadSnapshot)).digest("hex") });
    await mocks.db!("estimate_decisions").insert({ id: randomUUID(), workspaceId, estimateId: leadEstimateId, snapshotId: leadSnapshotId,
      estimateVersion: 2, outcome: "accepted", decisionDate: "2026-01-02", channel: "email",
      note: "", snapshotTotalCents: 10000, actorId: ownerId });
    search = await conversionSearch(new Request(`${searchUrl}?q=Lead%20work`));
    expect(await search.json()).toEqual([expect.objectContaining({ id: leadEstimateId })]);
    await mocks.db!("leads").where({ workspaceId, id: leadId }).update({ archivedAt: new Date() });
    expect(await (await conversionSearch(new Request(`${searchUrl}?q=Lead%20work`))).json()).toEqual([]);
    await mocks.db!("leads").where({ workspaceId, id: leadId }).update({ archivedAt: null });
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: new Date() });
    expect(await (await conversionSearch(new Request(`${searchUrl}?q=Accepted`))).json()).toEqual([]);
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    mocks.permissions.splice(mocks.permissions.indexOf("estimates.read"), 1);
    try { expect((await conversionSearch(new Request(searchUrl))).status).toBe(404); }
    finally { mocks.permissions.push("estimates.read"); }
    mocks.permissions.splice(mocks.permissions.indexOf("leads.read"), 1);
    try {
      expect(await (await conversionSearch(new Request(`${searchUrl}?q=Lead%20work`))).json()).toEqual([]);
      expect(await (await conversionSearch(new Request(`${searchUrl}?customerId=${customerId}`))).json())
        .toEqual([expect.objectContaining({ id: estimateId })]);
    } finally { mocks.permissions.push("leads.read"); }
    const searchOffice = randomUUID();
    await mocks.db!("users").insert({ id: searchOffice, name: "Search office", email: `${searchOffice}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    await mocks.db!("workspaceMemberships").insert({ workspaceId, userId: searchOffice, role: "office" });
    await mocks.db!("workspaceRolePolicies").where({ workspaceId, role: "office" }).delete();
    await mocks.db!("workspaceRolePolicies").insert([
      { workspaceId, role: "office", permission: "invoices.read", scope: "workspace" },
      { workspaceId, role: "office", permission: "invoices.create", scope: "workspace" },
      { workspaceId, role: "office", permission: "estimates.read", scope: "workspace" },
      { workspaceId, role: "office", permission: "customers.read", scope: "workspace" },
      { workspaceId, role: "office", permission: "leads.read", scope: "assigned" },
    ]);
    mocks.session.mockResolvedValue({ user: { id: searchOffice } });
    try {
      expect(await (await conversionSearch(new Request(`${searchUrl}?q=Lead%20work`))).json()).toEqual([]);
      expect(await (await conversionSearch(new Request(`${searchUrl}?customerId=${customerId}`))).json())
        .toEqual([expect.objectContaining({ id: estimateId })]);
      await mocks.db!("leads").where({ workspaceId, id: leadId }).update({ ownerId: searchOffice });
      expect(await (await conversionSearch(new Request(`${searchUrl}?q=Lead%20work`))).json())
        .toEqual([expect.objectContaining({ id: leadEstimateId })]);
    } finally { mocks.session.mockResolvedValue({ user: { id: ownerId } }); }
    await mocks.db!("estimate_snapshots").where({ id: leadSnapshotId }).delete();
    expect((await conversionSearch(new Request(`${searchUrl}?q=Lead%20work`))).status).toBe(422);
    const review = await conversionReview(request("GET"), { params: Promise.resolve({ estimateId }) });
    expect(review.status).toBe(200);
    const reviewed = await review.json();
    expect(reviewed).toMatchObject({ estimateId, snapshotHash, totalCents: 10000, customerAssociationUnverified: false });
    const body = { actorId: ownerId, submissionId: randomUUID(), estimateId,
      expectedVersion: reviewed.expectedVersion, snapshotHash, customerId, expectedCustomerVersion: reviewed.expectedCustomerVersion,
      parentType: reviewed.parentType, parentId: reviewed.parentId, expectedParentVersion: reviewed.expectedParentVersion };
    const route = { params: Promise.resolve({ submissionId: body.submissionId }) };
    const stale = await convert(request("POST", { ...body, expectedVersion: 1 }));
    expect(stale.status).toBe(409);
    const responses = await Promise.all([convert(request("POST", body)), convert(request("POST", body))]);
    expect(responses.map(response => response.status)).toEqual([200, 200]);
    const results = await Promise.all(responses.map(response => response.json()));
    expect(results[0]).toEqual(results[1]);
    expect(results[0]).toMatchObject({ state: "created", invoiceId: expect.any(String) });
    const duplicateBody = { ...body, submissionId: randomUUID() };
    expect(await (await convert(request("POST", duplicateBody))).json()).toEqual({ state: "duplicate" });
    const duplicateRoute = { params: Promise.resolve({ submissionId: duplicateBody.submissionId }) };
    const cancelledBody = { ...body, submissionId: randomUUID() };
    const cancelledRoute = { params: Promise.resolve({ submissionId: cancelledBody.submissionId }) };
    const savedPermissions = [...mocks.permissions];
    try {
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.create"), 1);
      expect((await conversionReview(request("GET"), { params: Promise.resolve({ estimateId }) })).status).toBe(404);
      expect(await (await resolveConversion(request("POST", body), route)).json()).toEqual(results[0]);
      expect(await (await resolveConversion(request("POST", duplicateBody), duplicateRoute)).json()).toEqual({ state: "duplicate" });
      expect(await (await resolveConversion(request("POST", cancelledBody), cancelledRoute)).json()).toEqual({ state: "cancelled" });
      mocks.permissions.push("invoices.create");
      expect(await (await convert(request("POST", cancelledBody))).json()).toEqual({ state: "cancelled" });
      expect((await resolveConversion(request("POST", { ...body, snapshotHash: "0".repeat(64) }), route)).status).toBe(409);
      mocks.session.mockResolvedValue({ user: { id: fieldId } });
      expect((await resolveConversion(request("POST", { ...body, actorId: fieldId }), route)).status).toBe(404);
    } finally {
      mocks.session.mockResolvedValue({ user: { id: ownerId } });
      mocks.permissions.splice(0, mocks.permissions.length, ...savedPermissions);
      await mocks.db!("invoices").where({ workspaceId, id: results[0].invoiceId }).delete();
    }
  });

  it("limits authorized conversion search results to fifty", async () => {
    const ids = Array.from({ length: 51 }, () => randomUUID());
    const rows = await mocks.db!("estimates").insert(ids.map(id => ({
      id, workspaceId, name: "Bounded conversion fixture", status: "accepted", version: 2,
      acceptedTotalCents: 10000, parentType: "customer", customerId,
    }))).returning<{ id: string; estimateNumber: number; revision: number }[]>(["id", "estimateNumber", "revision"]);
    const snapshots = rows.map(row => {
      const content: EstimateSnapshotPaperContent = {
        number: `EST-${String(row.estimateNumber).padStart(4, "0")}`, revision: row.revision, name: "Bounded conversion fixture",
        business: { name: "Business", address: "Street", phone: "123", email: "business@example.test",
          licenseLine: "", logoPath: null, requireServiceAddress: true },
        recipientName: "Frozen recipient", recipientEmail: "recipient@example.test", serviceAddress: "Frozen address",
        estimateDate: "2026-01-01", validUntil: "2026-12-30", preparedBy: "Someone",
        relatedRecord: "Original source", scope: "Frozen scope", message: "Frozen message", paymentTerms: "Net 30",
        termsNote: "Frozen terms", items: [{ description: "Repair", quantity: "2", unitPrice: "50",
          taxable: false, included: false, unit: "hours" }], discount: { type: "none" }, taxRate: "0",
        deposit: { type: "amount", value: "25" }, paymentLink: "https://example.test/estimate",
      };
      const snapshot = estimateFrozenSnapshotSchema.parse({ formatVersion: 1, content, amounts: estimateSharingAmounts(content) });
      return { id: randomUUID(), workspaceId, estimateId: row.id, content: JSON.stringify(snapshot),
        contentHash: createHash("sha256").update(JSON.stringify(snapshot)).digest("hex") };
    });
    await mocks.db!("estimate_snapshots").insert(snapshots);
    await mocks.db!("estimate_decisions").insert(snapshots.map(snapshot => ({
      id: randomUUID(), workspaceId, estimateId: snapshot.estimateId, snapshotId: snapshot.id,
      estimateVersion: 2, outcome: "accepted", decisionDate: "2026-01-02", channel: "email",
      note: "", snapshotTotalCents: 10000, actorId: ownerId,
    })));
    const response = await conversionSearch(new Request("https://app.example.test/api/invoices/conversion/search?q=Bounded%20conversion%20fixture"));
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveLength(50);
  });

  it("persists authorized Drafts, enforces feature and role gates, and reports stale saves", async () => {
    const body = { actorId: ownerId, submissionId: randomUUID(), customerId, parentType: "customer", parentId: customerId, values };
    const response = await POST(request("POST", body));
    expect(response.status).toBe(201);
    const saved = await response.json() as { id: string; version: number };
    const context = { params: Promise.resolve({ invoiceId: saved.id }) };
    expect((await POST(request("POST", body))).status).toBe(201);
    const resolved = await resolve(request("POST", body), { params: Promise.resolve({ submissionId: body.submissionId }) });
    expect(await resolved.json()).toEqual({ state: "created", invoiceId: saved.id });
    const mismatch = await resolve(request("POST", { ...body, values: { ...values, scope: "Changed" } }),
      { params: Promise.resolve({ submissionId: body.submissionId }) });
    expect(mismatch.status).toBe(409);
    const cancelledBody = { ...body, submissionId: randomUUID() };
    const cancelled = await resolve(request("POST", cancelledBody), { params: Promise.resolve({ submissionId: cancelledBody.submissionId }) });
    expect(await cancelled.json()).toEqual({ state: "cancelled" });
    const lateCreate = await POST(request("POST", cancelledBody));
    expect(lateCreate.status).toBe(409); expect((await lateCreate.json()).code).toBe("cancelled");
    expect(await mocks.db!("invoices").where({ workspaceId, submissionId: body.submissionId }).count<{ count: string }[]>({ count: "*" }))
      .toEqual([{ count: "1" }]);
    expect(await mocks.db!("invoices").where({ workspaceId, submissionId: cancelledBody.submissionId }).first()).toBeUndefined();
    const read = await GET(request("GET"), context);
    expect(read.status).toBe(200);
    expect((await read.json()).values.internalNotes).toBe("Private");
    expect((await PATCH(request("PATCH", { actorId: ownerId, expectedVersion: saved.version, values }), context)).status).toBe(200);
    const conflict = await PATCH(request("PATCH", { actorId: ownerId, expectedVersion: saved.version, values }), context);
    expect(conflict.status).toBe(409); expect((await conflict.json()).code).toBe("conflict");
    mocks.session.mockResolvedValue({ user: { id: fieldId } });
    expect((await GET(request("GET"), context)).status).toBe(404);
    expect((await PATCH(request("PATCH", { actorId: ownerId, expectedVersion: 2, values }), context)).status).toBe(422);
    expect((await resolve(request("POST", { ...body, actorId: fieldId }), { params: Promise.resolve({ submissionId: body.submissionId }) })).status).toBe(404);
    mocks.session.mockResolvedValue({ user: { id: ownerId } });
    const index = mocks.permissions.indexOf("invoices.read");
    mocks.permissions.splice(index, 1);
    expect((await GET(request("GET"), context)).status).toBe(404);
    expect((await POST(request("POST", { ...body, submissionId: randomUUID() }))).status).toBe(404);
    expect((await PATCH(request("PATCH", { actorId: ownerId, expectedVersion: 2, values }), context)).status).toBe(404);
    expect((await resolve(request("POST", body), { params: Promise.resolve({ submissionId: body.submissionId }) })).status).toBe(404);
    mocks.permissions.push("invoices.read");
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: new Date() });
    const stale = await PATCH(request("PATCH", { actorId: ownerId, expectedVersion: 2, values }), context);
    expect(stale.status).toBe(409); expect((await stale.json()).code).toBe("stale_context");
    const readonly = await GET(request("GET"), context);
    expect((await readonly.json()).canEdit).toBe(false);
  });

  it("searches and seeds invoice creation without estimate permissions", async () => {
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    const savedPermissions = [...mocks.permissions];
    mocks.permissions.splice(0, mocks.permissions.length, ...savedPermissions.filter(id => !id.startsWith("estimates.")));
    try {
      const search = await intake(new Request("https://app.example.test/api/invoices/intake?kind=customer"));
      expect(search.status).toBe(200);
      expect(await search.json()).toEqual([expect.objectContaining({ kind: "customer", id: customerId })]);
      const url = `https://app.example.test/api/invoices/creation-seed?parentType=customer&parentId=${customerId}&customerId=${customerId}`;
      const response = await seed(new Request(url));
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ workspaceId, customerId, parent: { id: customerId } });
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.create"), 1);
      expect((await intake(new Request("https://app.example.test/api/invoices/intake?kind=customer"))).status).toBe(404);
      expect((await seed(new Request(url))).status).toBe(404);
      mocks.permissions.push("invoices.create");
      mocks.session.mockResolvedValue({ user: { id: fieldId } });
      expect((await intake(new Request("https://app.example.test/api/invoices/intake?kind=customer"))).status).toBe(404);
      expect((await seed(new Request(url))).status).toBe(404);
    } finally {
      mocks.session.mockResolvedValue({ user: { id: ownerId } });
      mocks.permissions.splice(0, mocks.permissions.length, ...savedPermissions);
    }
  });

  it("reopens Draft context without creation access and hides unavailable parent data", async () => {
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    const savedPermissions = [...mocks.permissions];
    const created = await POST(request("POST", { actorId: ownerId, submissionId: randomUUID(),
      customerId, parentType: "customer", parentId: customerId, values }));
    expect(created.status).toBe(201);
    const { id } = await created.json() as { id: string };
    const route = { params: Promise.resolve({ invoiceId: id }) };
    const contextRequest = () => new Request(`https://app.example.test/api/invoices/${id}/editor-context?workspace=${workspaceId}`);
    try {
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.create"), 1);
      let response = await editorContext(contextRequest(), route);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ workspaceId, invoiceId: id, parent: { id: customerId }, members: expect.any(Array) });
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.update"), 1);
      response = await editorContext(contextRequest(), route);
      expect(await response.json()).toMatchObject({ parent: { id: customerId }, members: [] });
      mocks.permissions.splice(mocks.permissions.indexOf("customers.read"), 1);
      response = await editorContext(contextRequest(), route);
      expect(await response.json()).toEqual({ workspaceId, invoiceId: id, parent: null, members: [] });
      mocks.permissions.push("customers.read");
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: new Date() });
      response = await editorContext(contextRequest(), route);
      expect(await response.json()).toEqual({ workspaceId, invoiceId: id, parent: null, members: [] });
      expect((await GET(request("GET"), route)).status).toBe(200);
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.read"), 1);
      expect((await editorContext(contextRequest(), route)).status).toBe(404);
    } finally {
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
      mocks.permissions.splice(0, mocks.permissions.length, ...savedPermissions);
    }
  });

  it("lists bounded Drafts without leaking inaccessible parent types or customers", async () => {
    const leadId = randomUUID(), jobId = randomUUID();
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    await mocks.db!("leads").insert({ id: leadId, workspaceId, customerId, createdBy: ownerId,
      submissionId: randomUUID(), submissionHash: "fixture", name: "Lead", email: "", phone: "", service: "",
      address: "", details: "", notes: "", source: "other", stage: "new" });
    await mocks.db!("jobs").insert({ id: jobId, workspaceId, customerId, customerName: "Customer fixture", title: "Job",
      service: "", location: "", description: "" });
    for (const [type, id, name] of [["customer", customerId, "Literal %_ customer"], ["lead", leadId, "Literal %_ lead"],
      ["job", jobId, "Literal %_ job"]] as const) {
      const response = await POST(request("POST", { actorId: ownerId, submissionId: randomUUID(),
        customerId, parentType: type, parentId: id, values: { ...values, details: { ...values.details, name } } }));
      expect(response.status).toBe(201);
    }
    const read = (suffix = "") => list(new Request(`https://app.example.test/api/invoices?search=Literal%20%25_&${suffix}`));
    const savedPermissions = [...mocks.permissions];
    try {
      let response = await read();
      expect(response.status).toBe(200);
      let result = await response.json();
      expect(result.total).toBe(3);
      expect(result.rows.map((row: { parent: { type: string } }) => row.parent.type).sort()).toEqual(["customer", "job", "lead"]);
      response = await read("parent=lead");
      expect((await response.json()).total).toBe(1);
      await mocks.db!("leads").where({ workspaceId, id: leadId }).update({ archivedAt: new Date() });
      expect((await (await read("parent=lead")).json()).total).toBe(0);
      result = await (await read()).json();
      expect(result.rows.find((row: { name: string }) => row.name.endsWith("lead"))).toMatchObject({ customerName: null, parent: null });
      await mocks.db!("leads").where({ workspaceId, id: leadId }).update({ archivedAt: null });
      const otherCustomer = randomUUID();
      await mocks.db!("customers").insert({ id: otherCustomer, workspaceId, name: "Changed customer", type: "person",
        companyName: "", email: "", phone: "", location: "", internalNotes: "" });
      await mocks.db!("leads").where({ workspaceId, id: leadId }).update({ customerId: otherCustomer });
      expect((await (await read("parent=lead")).json()).total).toBe(0);
      result = await (await read()).json();
      expect(result.rows.find((row: { name: string }) => row.name.endsWith("lead"))).toMatchObject({ customerName: null, parent: null });
      await mocks.db!("leads").where({ workspaceId, id: leadId }).update({ customerId });
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: new Date() });
      result = await (await read()).json();
      expect(result.rows.every((row: { parent: unknown; customerName: unknown }) => row.parent === null && row.customerName === null)).toBe(true);
      expect((await (await read("parent=customer")).json()).total).toBe(0);
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
      mocks.permissions.splice(mocks.permissions.indexOf("leads.read"), 1);
      response = await read();
      result = await response.json();
      expect(result.total).toBe(3);
      expect(result.rows.find((row: { name: string }) => row.name.endsWith("lead"))).toMatchObject({ customerName: null, parent: null });
      expect((await (await read("parent=lead")).json()).total).toBe(0);
      mocks.permissions.splice(mocks.permissions.indexOf("customers.read"), 1);
      response = await read();
      result = await response.json();
      expect(result.rows.every((row: { parent: unknown; customerName: unknown }) => row.parent === null && row.customerName === null)).toBe(true);
      expect((await (await read("parent=customer")).json()).total).toBe(0);
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.create"), 1);
      expect((await read()).status).toBe(200);
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.read"), 1);
      expect((await read()).status).toBe(404);
    } finally {
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
      mocks.permissions.splice(0, mocks.permissions.length, ...savedPermissions);
    }
  });

  it("uses stable pagination and literal name search", async () => {
    for (let index = 0; index < 26; index++) {
      const response = await POST(request("POST", { actorId: ownerId, submissionId: randomUUID(),
        customerId, parentType: "customer", parentId: customerId,
        values: { ...values, details: { ...values.details, name: `Paged fixture ${index}` } } }));
      expect(response.status).toBe(201);
    }
    const otherWorkspace = randomUUID(), otherCustomer = randomUUID(), otherOwner = randomUUID();
    await mocks.db!("users").insert({ id: otherOwner, name: "Other owner", email: `${otherOwner}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    await mocks.db!.transaction(async trx => {
      await trx("workspaces").insert({ id: otherWorkspace, ownerId: otherOwner, businessName: "Other workspace",
        businessType: "test", postalCode: "", serviceRange: "" });
      await trx("workspaceMemberships").insert({ workspaceId: otherWorkspace, userId: otherOwner, role: "owner" });
      await initializeWorkspacePolicy(trx, { workspaceId: otherWorkspace, userId: otherOwner });
    });
    await mocks.db!("customers").insert({ id: otherCustomer, workspaceId: otherWorkspace, name: "Other customer", type: "person",
      companyName: "", email: "", phone: "", location: "", internalNotes: "" });
    await createInvoiceDraft(mocks.db!, { userId: otherOwner, workspaceId: otherWorkspace }, mocks.permissions,
      { workspaceId: otherWorkspace, submissionId: randomUUID(), customerId: otherCustomer,
        parentType: "customer", parentId: otherCustomer,
        values: { ...values, details: { ...values.details, name: "Paged fixture other workspace" } } });
    const read = async (page: number) => (await list(new Request(
      `https://app.example.test/api/invoices?search=Paged%20fixture&page=${page}&pageSize=25`))).json();
    const first = await read(1), second = await read(2);
    expect(first.total).toBe(26);
    expect(first.rows).toHaveLength(25);
    expect(second.rows).toHaveLength(1);
    expect(new Set([...first.rows, ...second.rows].map((row: { id: string }) => row.id)).size).toBe(26);
    expect((await (await list(new Request("https://app.example.test/api/invoices?search=Paged%20%25_"))).json()).total).toBe(0);
  });

  it("intersects assigned source access before parent filters and counts", async () => {
    const officeId = randomUUID();
    await mocks.db!("users").insert({ id: officeId, name: "Office fixture", email: `${officeId}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    await mocks.db!("workspaceMemberships").insert({ workspaceId, userId: officeId, role: "office" });
    await mocks.db!("workspaceRolePolicies").where({ workspaceId, role: "office" }).delete();
    await mocks.db!("workspaceRolePolicies").insert([
      { workspaceId, role: "office", permission: "invoices.read", scope: "workspace" },
      { workspaceId, role: "office", permission: "customers.read", scope: "workspace" },
      { workspaceId, role: "office", permission: "leads.read", scope: "assigned" },
      { workspaceId, role: "office", permission: "jobs.read", scope: "assigned" },
    ]);
    const lead = await mocks.db!("leads").where({ workspaceId, name: "Lead" }).first("id");
    const job = await mocks.db!("jobs").where({ workspaceId, title: "Job" }).first("id");
    mocks.session.mockResolvedValue({ user: { id: officeId } });
    const read = async (parent: string) => (await list(new Request(
      `https://app.example.test/api/invoices?search=Literal%20%25_&parent=${parent}`))).json();
    try {
      let all = await read("all");
      expect(all.total).toBe(3);
      expect(all.rows.filter((row: { parent: unknown }) => row.parent === null)).toHaveLength(2);
      expect((await read("lead")).total).toBe(0);
      expect((await read("job")).total).toBe(0);
      await mocks.db!("leads").where({ workspaceId, id: lead.id }).update({ ownerId: officeId });
      await mocks.db!("jobTeamMembers").insert({ workspaceId, jobId: job.id, userId: officeId });
      expect((await read("lead")).total).toBe(1);
      expect((await read("job")).total).toBe(1);
      all = await read("all");
      expect(all.rows.every((row: { parent: unknown }) => row.parent !== null)).toBe(true);
    } finally {
      mocks.session.mockResolvedValue({ user: { id: ownerId } });
    }
  });

  it.skipIf(process.env.INVOICE_BROWSER_REHEARSAL !== "1")("recovers a lost conversion across reload and tabs through the real HTTP service", async () => {
    const storyOrigin = "http://127.0.0.1:6006";
    const storyUrl = `${storyOrigin}/iframe.html?id=invoices-invoicecreatepage--browser-conversion-rehearsal&viewMode=story`;
    const browser = await chromium.launch();
    const context = await browser.newContext();
    const savedPermissions = [...mocks.permissions];
    let capturedBody = "", invoiceId = "";
    vi.stubEnv("BETTER_AUTH_URL", storyOrigin);
    try {
      await context.addInitScript(() => {
        Object.defineProperty(window, "__invoiceNativeFetch", { value: window.fetch.bind(window) });
      });
      await context.route("**/api/invoices**", async route => {
        const incoming = route.request(), url = new URL(incoming.url()), body = incoming.postData();
        const realRequest = new Request(incoming.url(), { method: incoming.method(),
          headers: { ...incoming.headers(), origin: storyOrigin }, ...(body === null ? {} : { body }) });
        let response: Response;
        if (url.pathname === "/api/invoices/conversion/search") response = await conversionSearch(realRequest);
        else if (url.pathname === "/api/invoices/conversion" && incoming.method() === "POST") {
          if (!body || capturedBody) throw new Error("Unexpected conversion submission.");
          capturedBody = body;
          response = await convert(realRequest);
          expect(response.status).toBe(200);
          const result = await response.json() as { state: string; invoiceId: string };
          expect(result.state).toBe("created");
          invoiceId = result.invoiceId;
          await route.abort("failed");
          return;
        } else {
          const review = url.pathname.match(/^\/api\/invoices\/conversion\/([^/]+)\/review$/);
          const resolution = url.pathname.match(/^\/api\/invoices\/conversion-operations\/([^/]+)\/resolve$/);
          const editor = url.pathname.match(/^\/api\/invoices\/([^/]+)\/editor-context$/);
          const invoice = url.pathname.match(/^\/api\/invoices\/([^/]+)$/);
          if (review) response = await conversionReview(realRequest, { params: Promise.resolve({ estimateId: review[1] }) });
          else if (resolution) {
            expect(JSON.parse(body!)).toEqual(JSON.parse(capturedBody));
            response = await resolveConversion(realRequest, { params: Promise.resolve({ submissionId: resolution[1] }) });
          } else if (editor) response = await editorContext(realRequest, { params: Promise.resolve({ invoiceId: editor[1] }) });
          else if (invoice) response = await GET(realRequest, { params: Promise.resolve({ invoiceId: invoice[1] }) });
          else throw new Error(`Unexpected browser request: ${url.pathname}`);
        }
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
      async function openPage() {
        const page = await context.newPage();
        await page.goto(storyUrl);
        await page.waitForFunction(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase === "finished");
        await page.evaluate(() => {
          const fetch = Reflect.get(window, "__invoiceNativeFetch");
          if (typeof fetch !== "function") throw new Error("Native browser fetch is unavailable.");
          window.fetch = fetch;
        });
        return page;
      }
      let page = await openPage();
      await page.getByRole("radio", { name: /Convert an estimate/ }).click();
      await page.getByRole("searchbox", { name: /Search estimates/i }).fill("Bounded conversion fixture");
      await page.getByRole("radio", { name: /Bounded conversion fixture/ }).first().click();
      await page.getByRole("button", { name: "Convert to invoice Draft" }).click();
      await page.getByText("The conversion outcome is uncertain. Resolve the pending request before starting another invoice.").waitFor();
      const submitted = JSON.parse(capturedBody) as { submissionId: string; estimateId: string };
      expect(invoiceId).toBeTruthy();
      await page.close();
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.create"), 1);
      page = await openPage();
      await page.getByText(submitted.submissionId).waitFor();
      const otherTab = await openPage();
      await otherTab.getByText(submitted.submissionId).waitFor();
      await page.getByRole("button", { name: "Resolve conversion" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Resolve", exact: true }).click();
      const name = page.getByRole("textbox", { name: /^Invoice name/ });
      await name.waitFor();
      expect(await name.inputValue()).toBe("Bounded conversion fixture");
      await otherTab.getByText(submitted.submissionId).waitFor({ state: "hidden" });
      const invoice = await mocks.db!("invoices").where({ workspaceId, id: invoiceId }).first("paymentLink", "totalCents");
      expect(invoice.paymentLink).toBe("");
      expect(Number(invoice.totalCents)).toBe(10000);
      expect(await mocks.db!("invoices").where({ workspaceId, submissionId: submitted.submissionId })
        .count<{ count: string }[]>({ count: "*" })).toEqual([{ count: "1" }]);
      expect((await mocks.db!("estimates").where({ workspaceId, id: submitted.estimateId }).first("status")).status).toBe("accepted");
    } finally {
      vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
      mocks.permissions.splice(0, mocks.permissions.length, ...savedPermissions);
      await context.close();
      await browser.close();
    }
  }, 120_000);

  it.skipIf(process.env.INVOICE_BROWSER_REHEARSAL !== "1")("loads the canonical list through the real HTTP and data service", async () => {
    const listWorkspace = "00000000-0000-4000-8000-000000000101", listUser = "invoice-list-story-user";
    const listCustomer = randomUUID();
    await mocks.db!("users").insert({ id: listUser, name: "List fixture", email: `${listUser}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    await mocks.db!.transaction(async trx => {
      await trx("workspaces").insert({ id: listWorkspace, ownerId: listUser, businessName: "List fixture",
        businessType: "test", postalCode: "", serviceRange: "" });
      await trx("workspaceMemberships").insert({ workspaceId: listWorkspace, userId: listUser, role: "owner" });
      await initializeWorkspacePolicy(trx, { workspaceId: listWorkspace, userId: listUser });
    });
    await mocks.db!("customers").insert({ id: listCustomer, workspaceId: listWorkspace, name: "List customer",
      type: "person", companyName: "", email: "", phone: "", location: "", internalNotes: "" });
    await createInvoiceDraft(mocks.db!, { userId: listUser, workspaceId: listWorkspace }, mocks.permissions,
      { workspaceId: listWorkspace, submissionId: randomUUID(), customerId: listCustomer, parentType: "customer", parentId: listCustomer,
        values: { ...values, details: { ...values.details, name: "Real list fixture" } } });
    const browser = await chromium.launch();
    const context = await browser.newContext();
    mocks.session.mockResolvedValue({ user: { id: listUser } });
    mocks.workspace.mockResolvedValue({ id: listWorkspace, suspendedAt: null });
    try {
      await context.addInitScript(() => {
        Object.defineProperty(window, "__invoiceNativeFetch", { value: window.fetch.bind(window) });
      });
      await context.route("**/api/invoices?**", async route => {
        const incoming = route.request();
        const result = await list(new Request(incoming.url(), { method: incoming.method(), headers: incoming.headers() }));
        await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
      });
      const page = await context.newPage();
      await page.goto("http://127.0.0.1:6006/iframe.html?id=invoices-invoicedraftlistpage--empty&viewMode=story");
      await page.waitForFunction(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase === "finished");
      await page.evaluate(() => {
        const fetch = Reflect.get(window, "__invoiceNativeFetch");
        if (typeof fetch !== "function") throw new Error("Native browser fetch is unavailable.");
        window.fetch = fetch;
      });
      await page.getByRole("searchbox").fill("Real list fixture");
      await page.getByText("Real list fixture").filter({ visible: true }).waitFor();
      await page.getByText("List customer").filter({ visible: true }).waitFor();
    } finally {
      mocks.session.mockResolvedValue({ user: { id: ownerId } });
      mocks.workspace.mockResolvedValue({ id: workspaceId, suspendedAt: null });
      await context.close();
      await browser.close();
    }
  }, 120_000);

  it.skipIf(process.env.INVOICE_BROWSER_REHEARSAL !== "1")("recovers lost saves through the browser and real HTTP service", async () => {
    const storyOrigin = "http://127.0.0.1:6006";
    const storyUrl = `${storyOrigin}/iframe.html?id=invoices-invoicedrafteditor--reload-recovery&viewMode=story`;
    const browser = await chromium.launch();
    vi.stubEnv("BETTER_AUTH_URL", storyOrigin);
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    try {
      for (const ordering of ["create-first", "retry-first", "cancel-first"] as const) {
        const context = await browser.newContext();
        let capturedBody = "";
        let submissionId = "";
        let invoiceId = "";
        try {
          await context.addInitScript(() => {
            Object.defineProperty(window, "__invoiceNativeFetch", { value: window.fetch.bind(window) });
          });
          await context.route("**/api/invoices**", async (route: Route) => {
            const incoming = route.request();
            const url = new URL(incoming.url());
            const body = incoming.postData();
            const realRequest = new Request(incoming.url(), {
              method: incoming.method(), headers: { ...incoming.headers(), origin: storyOrigin },
              ...(body === null ? {} : { body }),
            });
            let result: Response;
            if (url.pathname === "/api/invoices" && incoming.method() === "POST") {
              if (!body) throw new Error("Missing browser invoice submission.");
              if (capturedBody) {
                if (ordering !== "retry-first") throw new Error("Unexpected repeated browser submission.");
                expect(JSON.parse(body)).toEqual(JSON.parse(capturedBody));
                result = await POST(realRequest);
                await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
                return;
              }
              const parsed: unknown = JSON.parse(body);
              if (!parsed || typeof parsed !== "object" || !("submissionId" in parsed) ||
                  typeof parsed.submissionId !== "string") throw new Error("Invalid browser invoice submission.");
              capturedBody = body;
              submissionId = parsed.submissionId;
              if (ordering !== "cancel-first") {
                result = await POST(realRequest);
                expect(result.status).toBe(201);
                const saved: unknown = await result.json();
                if (!saved || typeof saved !== "object" || !("id" in saved) || typeof saved.id !== "string") {
                  throw new Error("Invalid invoice save result.");
                }
                invoiceId = saved.id;
              }
              await route.abort("failed");
              return;
            }
            const match = url.pathname.match(/^\/api\/invoices\/creation-operations\/([^/]+)\/resolve$/);
            if (!match || incoming.method() !== "POST") throw new Error("Unexpected browser invoice request.");
            result = await resolve(realRequest, { params: Promise.resolve({ submissionId: match[1] }) });
            await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
          });
          async function openEditor(): Promise<Page> {
            const page = await context.newPage();
            await page.goto(storyUrl);
            await page.waitForFunction(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase === "finished");
            await page.evaluate(() => {
              const fetch = Reflect.get(window, "__invoiceNativeFetch");
              if (typeof fetch !== "function") throw new Error("Native browser fetch is unavailable.");
              window.fetch = fetch;
            });
            return page;
          }
          let page = await openEditor();
          await page.getByRole("button", { name: "Save draft" }).click();
          await page.getByText("The save was not confirmed. Retry or resolve the pending submission before creating another invoice.").waitFor();
          expect(submissionId).toBeTruthy();
          expect(capturedBody).toBeTruthy();
          await page.close();
          page = await openEditor();
          await page.getByText(submissionId).waitFor();
          const otherTab = await openEditor();
          await otherTab.getByText(submissionId).waitFor();
          if (ordering === "cancel-first") {
            mocks.session.mockResolvedValue({ user: { id: fieldId } });
            await page.getByRole("button", { name: "Resolve save" }).click();
            await page.getByRole("alertdialog").getByRole("button", { name: "Resolve", exact: true }).click();
            await page.getByText("The save could not be resolved. Its browser copy is retained; try again when access is restored.").waitFor();
            await page.getByText(submissionId).waitFor();
            mocks.session.mockResolvedValue({ user: { id: ownerId } });
          }
          if (ordering === "retry-first") {
            await page.getByRole("button", { name: "Retry save" }).click();
          } else {
            await page.getByRole("button", { name: "Resolve save" }).click();
            await page.getByRole("alertdialog").getByRole("button", { name: "Resolve", exact: true }).click();
          }
          if (ordering !== "cancel-first") {
            await page.getByText(`Invoice draft created: ${invoiceId}. Reopen it before making further changes.`).waitFor();
            expect(await mocks.db!("invoices").where({ workspaceId, submissionId }).count<{ count: string }[]>({ count: "*" })).toEqual([{ count: "1" }]);
            expect(await mocks.db!("invoices").where({ workspaceId, submissionId }).first("internalNotes", "paymentLink")).toEqual({
              internalNotes: "Confirm access with the office.", paymentLink: "https://payments.example.test/recovery",
            });
          } else {
            await page.getByText("The pending save was cancelled. No invoice was created by it.").waitFor();
            const late = await POST(new Request(`${storyOrigin}/api/invoices`, {
              method: "POST", headers: { Origin: storyOrigin, "Content-Type": "application/json" }, body: capturedBody,
            }));
            expect(late.status).toBe(409);
            expect((await late.json()).code).toBe("cancelled");
            expect(await mocks.db!("invoices").where({ workspaceId, submissionId }).count<{ count: string }[]>({ count: "*" })).toEqual([{ count: "0" }]);
          }
          await page.getByText(submissionId).waitFor({ state: "hidden" });
          await otherTab.getByText(submissionId).waitFor({ state: "hidden" });
          await page.reload();
          await page.getByRole("button", { name: "Save draft" }).waitFor();
          expect(await page.getByText(submissionId).count()).toBe(0);
        } finally {
          mocks.session.mockResolvedValue({ user: { id: ownerId } });
          await context.close();
        }
      }
    } finally {
      vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
      await browser.close();
    }
  }, 120_000);

  it.skipIf(process.env.INVOICE_BROWSER_REHEARSAL !== "1")("recovers from intake after the original customer becomes unavailable", async () => {
    const storyOrigin = "http://127.0.0.1:6006";
    const browser = await chromium.launch();
    const context = await browser.newContext();
    vi.stubEnv("BETTER_AUTH_URL", storyOrigin);
    mocks.session.mockResolvedValue({ user: { id: ownerId } });
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    let submissionId = "", invoiceId = "";
    try {
      await context.addInitScript(() => {
        Object.defineProperty(window, "__invoiceNativeFetch", { value: window.fetch.bind(window) });
      });
      await context.route("**/api/invoices**", async route => {
        const incoming = route.request(), url = new URL(incoming.url()), body = incoming.postData();
        const realRequest = new Request(incoming.url(), { method: incoming.method(),
          headers: { ...incoming.headers(), origin: storyOrigin }, ...(body === null ? {} : { body }) });
        if (url.pathname === "/api/invoices" && incoming.method() === "POST") {
          if (!body) throw new Error("Missing browser invoice submission.");
          const parsed: unknown = JSON.parse(body);
          if (!parsed || typeof parsed !== "object" || !("submissionId" in parsed) || typeof parsed.submissionId !== "string") {
            throw new Error("Invalid browser invoice submission.");
          }
          submissionId = parsed.submissionId;
          const response = await POST(realRequest);
          expect(response.status).toBe(201);
          const result: unknown = await response.json();
          if (!result || typeof result !== "object" || !("id" in result) || typeof result.id !== "string") {
            throw new Error("Invalid invoice save result.");
          }
          invoiceId = result.id;
          await route.abort("failed");
          return;
        }
        const match = url.pathname.match(/^\/api\/invoices\/creation-operations\/([^/]+)\/resolve$/);
        if (!match || incoming.method() !== "POST") throw new Error("Unexpected invoice recovery request.");
        const response = await resolve(realRequest, { params: Promise.resolve({ submissionId: match[1] }) });
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
      async function openStory(id: string) {
        const page = await context.newPage();
        await page.goto(`${storyOrigin}/iframe.html?id=${id}&viewMode=story`);
        await page.waitForFunction(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase === "finished");
        await page.evaluate(() => {
          const fetch = Reflect.get(window, "__invoiceNativeFetch");
          if (typeof fetch !== "function") throw new Error("Native browser fetch is unavailable.");
          window.fetch = fetch;
        });
        return page;
      }
      const editor = await openStory("invoices-invoicedrafteditor--reload-recovery");
      await editor.getByRole("button", { name: "Save draft" }).click();
      await editor.getByText("The save was not confirmed. Retry or resolve the pending submission before creating another invoice.").waitFor();
      await editor.close();
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: new Date() });
      const intakePage = await openStory("invoices-invoiceintakeroute--recovery-integration");
      await intakePage.getByText(submissionId).waitFor();
      await intakePage.getByRole("button", { name: "Resolve save" }).click();
      await intakePage.getByRole("alertdialog").getByRole("button", { name: "Resolve", exact: true }).click();
      await intakePage.getByText(`Invoice draft created: ${invoiceId}. Reopen it before making further changes.`).waitFor();
      expect(await mocks.db!("invoices").where({ workspaceId, submissionId }).count<{ count: string }[]>({ count: "*" })).toEqual([{ count: "1" }]);
      await intakePage.reload();
      await intakePage.waitForFunction(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase === "finished");
      await intakePage.getByText("You do not have access to a customer, Job or Lead that can be used for this document.").waitFor();
      expect(await intakePage.getByText(submissionId).count()).toBe(0);
    } finally {
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
      await context.close();
      await browser.close();
    }
  }, 120_000);

  it.skipIf(process.env.INVOICE_BROWSER_REHEARSAL !== "1")("creates from intake and reopens a recovered archived Draft through real handlers", async () => {
    const origin = "http://127.0.0.1:6006", browser = await chromium.launch(), browserContext = await browser.newContext();
    const savedPermissions = [...mocks.permissions];
    let invoiceId = "", submissionId = "";
    vi.stubEnv("BETTER_AUTH_URL", origin);
    mocks.session.mockResolvedValue({ user: { id: ownerId } });
    await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    try {
      await browserContext.addInitScript(() => {
        Object.defineProperty(window, "__invoiceNativeFetch", { value: window.fetch.bind(window) });
      });
      await browserContext.route("**/api/invoices**", async route => {
        const incoming = route.request(), url = new URL(incoming.url()), body = incoming.postData();
        const real = new Request(incoming.url(), { method: incoming.method(), headers: { ...incoming.headers(), origin },
          ...(body === null ? {} : { body }) });
        let response: Response;
        if (url.pathname === "/api/invoices/intake") response = await intake(real);
        else if (url.pathname === "/api/invoices/creation-seed") response = await seed(real);
        else if (url.pathname === "/api/invoices" && incoming.method() === "POST") {
          if (!body) throw new Error("Missing browser invoice submission.");
          const parsed = JSON.parse(body) as { submissionId: string };
          submissionId = parsed.submissionId;
          response = await POST(real);
          expect(response.status).toBe(201);
          invoiceId = ((await response.json()) as { id: string }).id;
          await route.abort("failed");
          return;
        } else {
          const resolution = url.pathname.match(/^\/api\/invoices\/creation-operations\/([^/]+)\/resolve$/);
          const editor = url.pathname.match(/^\/api\/invoices\/([^/]+)\/editor-context$/);
          const draft = url.pathname.match(/^\/api\/invoices\/([^/]+)$/);
          if (resolution) response = await resolve(real, { params: Promise.resolve({ submissionId: resolution[1] }) });
          else if (editor) response = await editorContext(real, { params: Promise.resolve({ invoiceId: editor[1] }) });
          else if (draft) response = await GET(real, { params: Promise.resolve({ invoiceId: draft[1] }) });
          else throw new Error("Unexpected invoice request.");
        }
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
      async function openPage() {
        const page = await browserContext.newPage();
        await page.goto(`${origin}/iframe.html?id=invoices-invoicecreatepage--browser-rehearsal&viewMode=story`);
        await page.waitForFunction(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase === "finished");
        await page.evaluate(() => {
          const fetch = Reflect.get(window, "__invoiceNativeFetch");
          if (typeof fetch !== "function") throw new Error("Native browser fetch is unavailable.");
          window.fetch = fetch;
        });
        return page;
      }
      const createPage = await openPage();
      await createPage.getByRole("radio", { name: /No, choose/ }).click();
      await createPage.getByRole("radio", { name: /Customer fixture/ }).click();
      await createPage.getByRole("button", { name: "Continue to invoice details" }).click();
      await createPage.getByRole("textbox", { name: /^Invoice name/ }).fill("Rehearsal invoice");
      await createPage.getByRole("button", { name: "Save draft" }).click();
      await createPage.getByText("The save was not confirmed. Retry or resolve the pending submission before creating another invoice.").waitFor();
      await createPage.close();
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: new Date() });
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.create"), 1);
      const recovered = await openPage();
      await recovered.getByText(submissionId).waitFor();
      await recovered.getByRole("button", { name: "Resolve save" }).click();
      await recovered.getByRole("alertdialog").getByRole("button", { name: "Resolve", exact: true }).click();
      await recovered.getByText("The customer or linked record changed. Restore the original relationship before editing.").waitFor();
      await recovered.getByText("Rehearsal invoice").waitFor();
      expect(await recovered.getByRole("textbox", { name: /^Invoice name/ }).count()).toBe(0);
      expect(await mocks.db!("invoices").where({ workspaceId, id: invoiceId, submissionId }).count<{ count: string }[]>({ count: "*" })).toEqual([{ count: "1" }]);
    } finally {
      await mocks.db!("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
      mocks.permissions.splice(0, mocks.permissions.length, ...savedPermissions);
      vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
      await browserContext.close();
      await browser.close();
    }
  }, 120_000);

  it("records and reverses invoice payments through actor-bound HTTP", async () => {
    const db = mocks.db!;
    const previousSettings = await db("workspaceEstimateSettings").where({ workspaceId }).first();
    const previousCounter = await db("workspaceInvoiceCounters").where({ workspaceId })
      .first<{ lastNumber: number }>("lastNumber");
    await db("workspaceEstimateSettings").insert({
      workspaceId, businessName: "Fixture business", address: "Street", phone: "555-0100",
      replyToEmail: "office@example.test", requireServiceAddress: false,
    }).onConflict("workspaceId").merge();
    const saved = await createInvoiceDraft(db, { userId: ownerId, workspaceId }, permissionIds, {
      workspaceId, customerId, parentType: "customer", parentId: customerId,
      submissionId: randomUUID(),
      values: {
        ...values,
        details: { ...values.details, recipientName: "Customer" },
        items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
        terms: { ...values.terms, issueDate: "2026-11-27", dueDate: "9999-12-31" },
      },
    });
    const route = { params: Promise.resolve({ invoiceId: saved.id }) };
    const reviewResponse = await issuanceReview(request("GET"), route);
    expect(reviewResponse.status).toBe(200);
    const reviewed = await reviewResponse.json();
    const issued = await issue(request("POST", {
      actorId: ownerId,
      submissionId: randomUUID(),
      expectedVersion: reviewed.version,
      reviewHash: reviewed.reviewHash,
    }), route);
    expect(issued.status).toBe(200);

    const read = await paymentRead(request("GET"), route);
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("private, no-store");
    const unpaid = await read.json();
    expect(unpaid).toMatchObject({
      invoiceId: saved.id,
      snapshotHash: expect.any(String),
      status: "unpaid",
      canManagePayments: true,
    });
    const command = {
      actorId: ownerId,
      workspaceId,
      invoiceId: saved.id,
      expectedSnapshotHash: unpaid.snapshotHash,
      action: "record",
      paymentDate: "2026-11-27",
    };
    const malformedJson = new Request("https://app.example.test/api/invoices", {
      method: "POST",
      headers: { Origin: "https://app.example.test", "Content-Type": "application/json" },
      body: "{",
    });
    expect((await paymentMutation(malformedJson, route)).status).toBe(400);
    expect((await paymentMutation(request("POST", {
      ...command, actorId: fieldId,
    }), route)).status).toBe(422);
    expect((await paymentMutation(request("POST", {
      ...command, paymentDate: "not-a-date",
    }), route)).status).toBe(422);
    expect((await paymentMutation(new Request("https://app.example.test/api/invoices", {
      method: "POST",
      headers: { Origin: "https://other.example.test", "Content-Type": "application/json" },
      body: JSON.stringify(command),
    }), route)).status).toBe(403);

    const recorded = await paymentMutation(request("POST", command), route);
    expect(recorded.status).toBe(200);
    expect(await recorded.json()).toMatchObject({ action: "recorded", invoiceId: saved.id });
    expect((await paymentMutation(request("POST", command), route)).status).toBe(409);
    const paid = await paymentRead(request("GET"), route);
    const activePayment = await paid.json();
    expect(activePayment).toMatchObject({ status: "paid", paymentDate: "2026-11-27" });
    const voidCommand = { actorId: ownerId, workspaceId, invoiceId: saved.id,
      expectedSnapshotHash: unpaid.snapshotHash, reason: "Duplicate" };
    expect((await voidMutation(request("POST", voidCommand), route)).status).toBe(409);
    const reversal = {
      actorId: ownerId,
      workspaceId,
      invoiceId: saved.id,
      expectedSnapshotHash: activePayment.snapshotHash,
      action: "reverse",
      expectedPaymentId: activePayment.currentPaymentId,
      reason: "Duplicate entry",
    };
    expect((await paymentMutation(request("POST", {
      ...reversal, expectedPaymentId: randomUUID(),
    }), route)).status).toBe(409);
    const reversed = await paymentMutation(request("POST", reversal), route);
    expect(reversed.status).toBe(200);
    expect(await reversed.json()).toMatchObject({ action: "reversed", invoiceId: saved.id });
    expect(await (await paymentRead(request("GET"), route)).json()).toMatchObject({
      status: "unpaid",
      currentPaymentId: null,
      history: [
        { action: "reversed", amountCents: 10000, reason: "Duplicate entry" },
        { action: "recorded", amountCents: 10000 },
      ],
    });

    mocks.permissions.splice(mocks.permissions.indexOf("invoices.paymentRecord"), 1);
    try {
      expect(await (await paymentRead(request("GET"), route)).json())
        .toMatchObject({ canManagePayments: false });
      expect((await paymentMutation(request("POST", command), route)).status).toBe(404);
    } finally { mocks.permissions.push("invoices.paymentRecord"); }
    mocks.session.mockResolvedValue({ user: { id: fieldId } });
    try { expect((await paymentRead(request("GET"), route)).status).toBe(404); }
    finally { mocks.session.mockResolvedValue({ user: { id: ownerId } }); }
    const voidReview = await voidRead(request("GET"), route);
    expect(voidReview.headers.get("cache-control")).toBe("private, no-store");
    expect(await voidReview.json()).toMatchObject({ status: "unpaid", canVoid: true });
    expect((await voidMutation(request("POST", { ...voidCommand, actorId: fieldId }), route)).status).toBe(422);
    expect((await voidMutation(request("POST", { ...voidCommand, reason: " " }), route)).status).toBe(422);
    expect((await voidMutation(request("POST", { ...voidCommand, expectedSnapshotHash: "0".repeat(64) }), route)).status).toBe(409);
    expect((await voidMutation(new Request("https://app.example.test/api/invoices", {
      method: "POST", headers: { Origin: "https://other.example.test", "Content-Type": "application/json" },
      body: JSON.stringify(voidCommand),
    }), route)).status).toBe(403);
    mocks.permissions.splice(mocks.permissions.indexOf("invoices.void"), 1);
    try {
      expect(await (await voidRead(request("GET"), route)).json()).toMatchObject({ canVoid: false });
      expect((await voidMutation(request("POST", voidCommand), route)).status).toBe(404);
    } finally { mocks.permissions.push("invoices.void"); }
    expect((await voidMutation(request("POST", voidCommand), route)).status).toBe(200);
    expect(await (await voidRead(request("GET"), route)).json()).toMatchObject({ status: "void" });
    expect((await paymentMutation(request("POST", command), route)).status).toBe(409);
    expect((await voidMutation(request("POST", voidCommand), route)).status).toBe(409);
    await db("invoiceVoids").where({ workspaceId, invoiceId: saved.id }).delete();
    await db("invoicePaymentEvents").where({ workspaceId, invoiceId: saved.id }).delete();
    await db("invoiceIssuances").where({ workspaceId, invoiceId: saved.id }).delete();
    if (previousSettings) {
      await db("workspaceEstimateSettings").insert({
        ...previousSettings, paymentTermPresets: JSON.stringify(previousSettings.paymentTermPresets),
      }).onConflict("workspaceId").merge();
    } else {
      await db("workspaceEstimateSettings").where({ workspaceId }).delete();
    }
    if (previousCounter) {
      await db("workspaceInvoiceCounters").where({ workspaceId }).update({
        lastNumber: previousCounter.lastNumber,
      });
    } else {
      await db("workspaceInvoiceCounters").where({ workspaceId }).delete();
    }
  });

  it("issues and resolves invoice submissions through the real HTTP and service boundary", async () => {
    const db = mocks.db!;
    const counter = await db("workspaceInvoiceCounters").where({ workspaceId }).first("lastNumber");
    const invoiceNumber = `INV-${String((counter?.lastNumber ?? 0) + 1).padStart(4, "0")}`;
    await db("workspaceEstimateSettings").insert({
      workspaceId, businessName: "Fixture business", address: "Street", phone: "555-0100",
      replyToEmail: "office@example.test", requireServiceAddress: false,
    }).onConflict("workspaceId").merge();
    const saved = await createInvoiceDraft(db, { userId: ownerId, workspaceId }, permissionIds, {
      workspaceId, customerId, parentType: "customer", parentId: customerId, submissionId: randomUUID(),
      values: { ...values, details: { ...values.details, name: "Issued list rehearsal", recipientName: "Customer" },
        items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
        terms: { ...values.terms, dueDate: "9999-12-31" } },
    });
    const route = { params: Promise.resolve({ invoiceId: saved.id }) };
    const reviewResponse = await issuanceReview(request("GET"), route);
    expect(reviewResponse.status).toBe(200);
    const reviewed = await reviewResponse.json();
    expect(reviewed).toMatchObject({ invoiceId: saved.id, canIssue: true, issues: [], reviewHash: expect.any(String) });
    const body = { actorId: ownerId, submissionId: randomUUID(), expectedVersion: reviewed.version, reviewHash: reviewed.reviewHash };
    const cancelled = { ...body, submissionId: randomUUID() };
    expect(await (await resolveIssuance(request("POST", cancelled), route)).json()).toEqual({ state: "cancelled" });
    expect((await issue(request("POST", cancelled), route)).status).toBe(409);
    const issued = await issue(request("POST", body), route);
    expect(issued.status).toBe(200);
    const result = await issued.json();
    expect(result).toMatchObject({ invoiceId: saved.id, number: invoiceNumber });
    expect(await (await issue(request("POST", body), route)).json()).toEqual(result);
    const permissionIndex = mocks.permissions.indexOf("invoices.issue");
    mocks.permissions.splice(permissionIndex, 1);
    try {
      expect(await (await resolveIssuance(request("POST", body), route)).json()).toEqual({ state: "issued", result });
      expect((await issue(request("POST", body), route)).status).toBe(404);
      const paper = await (await issuedRead(request("GET"), route)).json();
      expect(paper.paper.content.number).toBe(invoiceNumber);
      expect(JSON.stringify(paper)).not.toContain("Private");
      const readList = async (view: string) => list(new Request(
        `https://app.example.test/api/invoices?view=${view}&search=Issued%20list%20rehearsal`));
      const all = await readList("all");
      expect(all.status).toBe(200);
      expect(all.headers.get("cache-control")).toBe("private, no-store");
      expect(await all.json()).toMatchObject({ total: 1, rows: [{
        id: saved.id, status: "unpaid", number: invoiceNumber, delivery: "notSent",
      }] });
      expect((await (await readList("unpaid")).json()).total).toBe(1);
      expect((await (await readList("sent")).json()).total).toBe(0);
      expect((await (await readList("paid")).json()).total).toBe(0);
      expect((await (await readList("drafts")).json()).total).toBe(0);
      const draftList = await list(new Request(
        "https://app.example.test/api/invoices?search=Issued%20list%20rehearsal"));
      expect(draftList.status).toBe(200);
      expect(await draftList.json()).toMatchObject({ query: { search: "Issued list rehearsal" }, total: 0, rows: [] });
    } finally { mocks.permissions.push("invoices.issue"); }
    mocks.session.mockResolvedValue({ user: { id: fieldId } });
    try { expect((await issuedRead(request("GET"), route)).status).toBe(404); }
    finally { mocks.session.mockResolvedValue({ user: { id: ownerId } }); }
  });

  it.skipIf(process.env.INVOICE_BROWSER_REHEARSAL !== "1")("recovers a lost issuance response after closing the review page", async () => {
    const db = mocks.db!;
    await db("workspaceEstimateSettings").insert({
      workspaceId, businessName: "Fixture business", address: "Street", phone: "555-0100",
      replyToEmail: "office@example.test", requireServiceAddress: false,
    }).onConflict("workspaceId").merge();
    const draft = await createInvoiceDraft(db, { userId: ownerId, workspaceId }, permissionIds, {
      workspaceId, customerId, parentType: "customer", parentId: customerId, submissionId: randomUUID(),
      values: { ...values, details: { ...values.details, recipientName: "Customer" },
        items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
        terms: { ...values.terms, dueDate: "9999-12-31" } },
    });
    const origin = "http://127.0.0.1:6006";
    vi.stubEnv("BETTER_AUTH_URL", origin);
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const permissions = [...mocks.permissions];
    let capturedBody = "";
    try {
      await context.route("**/api/invoices/**", async route => {
        const incoming = route.request(), url = new URL(incoming.url());
        const match = url.pathname.match(/^\/api\/invoices\/([^/]+)\/(review|issue|issuance-resolution|issued|delivery|response|public-link)$/);
        if (!match) throw new Error(`Unexpected issuance request: ${url.pathname}`);
        const body = incoming.postData();
        const actual = new Request(incoming.url(), { method: incoming.method(),
          headers: { ...incoming.headers(), origin }, ...(body === null ? {} : { body }) });
        const routeContext = { params: Promise.resolve({ invoiceId: match[1] }) };
        if (match[2] === "issue") {
          if (!body || capturedBody) throw new Error("Unexpected repeated issuance.");
          capturedBody = body;
          const response = await issue(actual, routeContext);
          expect(response.status).toBe(200);
          await route.abort("failed");
          return;
        }
        const handlers = { review: issuanceReview, issued: issuedRead, delivery: deliveryRead,
          response: responseRead, "public-link": publicLinkMutation, "issuance-resolution": resolveIssuance };
        const handler = handlers[match[2] as keyof typeof handlers];
        const response = await handler(actual, routeContext);
        await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
      });
      async function openReview() {
        const page = await context.newPage();
        await page.goto(`${origin}/iframe.html?id=invoices-invoicereviewroute--browser-rehearsal&viewMode=story&args=invoiceId:${draft.id}`);
        await page.waitForFunction(() => Reflect.get(window, "__STORYBOOK_PREVIEW__")?.currentRender?.phase === "finished");
        return page;
      }
      let page = await openReview();
      await page.getByRole("button", { name: "Publish without emailing" }).click();
      await page.getByText("The issuance outcome is uncertain. Resolve it before continuing.").waitFor();
      expect(capturedBody).not.toBe("");
      const { number } = await db("invoiceIssuances").where({ workspaceId, invoiceId: draft.id }).first("number");
      const invoiceNumber = `INV-${String(number).padStart(4, "0")}`;
      await page.close();
      mocks.permissions.splice(mocks.permissions.indexOf("invoices.issue"), 1);
      page = await openReview();
      await page.getByRole("button", { name: "Resolve issuance" }).click();
      await page.getByText(invoiceNumber, { exact: true }).waitFor();
      expect(await db("invoiceIssuances").where({ workspaceId, invoiceId: draft.id }).count<{ count: string }[]>({ count: "*" }))
        .toEqual([{ count: "1" }]);
      await page.reload();
      await page.getByText(invoiceNumber, { exact: true }).waitFor();
      expect(await page.getByRole("button", { name: "Resolve issuance" }).count()).toBe(0);
    } finally {
      mocks.permissions.splice(0, mocks.permissions.length, ...permissions);
      vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
      await context.close();
      await browser.close();
    }
  }, 120_000);

  it("deletes a workspace with lead-linked invoices and cancellation tombstones", async () => {
    const userId = randomUUID(), deletedWorkspace = randomUUID(), customer = randomUUID(), lead = randomUUID();
    const db = mocks.db!;
    await db("users").insert({ id: userId, name: "Deletion fixture", email: `${userId}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    await db.transaction(async trx => {
      await trx("workspaces").insert({ id: deletedWorkspace, ownerId: userId, businessName: "Deletion fixture",
        businessType: "test", postalCode: "", serviceRange: "" });
      await trx("workspaceMemberships").insert({ workspaceId: deletedWorkspace, userId, role: "owner" });
      await initializeWorkspacePolicy(trx, { workspaceId: deletedWorkspace, userId });
    });
    await db("accounts").insert({ id: randomUUID(), userId, accountId: userId, providerId: "credential",
      password: "fixture", createdAt: new Date(), updatedAt: new Date() });
    await db("sessions").insert({ id: randomUUID(), userId, token: randomUUID(), expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(), updatedAt: new Date() });
    await db("workspaceAITokenBudgets").insert({ workspaceId: deletedWorkspace, monthlyTokens: 1000 });
    await db("customers").insert({ id: customer, workspaceId: deletedWorkspace, name: "Customer fixture", type: "person",
      companyName: "", email: "", phone: "", location: "", internalNotes: "" });
    await db("leads").insert({ id: lead, workspaceId: deletedWorkspace, customerId: customer, createdBy: userId,
      submissionId: randomUUID(), submissionHash: "fixture", name: "Lead fixture", email: "", phone: "", service: "",
      address: "", details: "", notes: "", source: "other", stage: "new" });
    const identity = { userId, workspaceId: deletedWorkspace };
    const input = { workspaceId: deletedWorkspace, customerId: customer, parentType: "lead", parentId: lead,
      submissionId: randomUUID(), values: { ...values, items: [
        { description: "Fixture", quantity: "1", unitPrice: "10", taxable: false, included: false },
      ] } };
    const draft = await createInvoiceDraft(db, identity, permissionIds, input);
    await resolveInvoiceDraftCreation(db, identity, permissionIds, { ...input, submissionId: randomUUID() });
    await resolveInvoiceIssuance(db, identity, permissionIds, { workspaceId: deletedWorkspace, invoiceId: draft.id,
      expectedVersion: draft.version, reviewHash: "a".repeat(64), submissionId: randomUUID() });
    await requestAccountDeletion(db, userId, deletedWorkspace, "Deletion fixture", async () => true);
    expect(await db("sessions").where({ userId }).first()).toBeUndefined();
    await expect(createInvoiceDraft(db, identity, permissionIds, { ...input, submissionId: randomUUID() })).rejects.toThrow();
    await db.transaction(async trx => {
      await trx.raw("SET LOCAL ROLE ??", ["salesmora_worker"]);
      await processAccountDeletions(trx);
    });
    expect((await db("accountDeletionRequests").where({ userId }).first()).state).toBe("completed");
    expect(await db("workspaces").where({ id: deletedWorkspace }).first()).toBeUndefined();
    expect(await db("users").where({ id: userId }).first()).toBeUndefined();
    expect(await db("leads").where({ workspaceId: deletedWorkspace }).first()).toBeUndefined();
    expect(await db("invoices").where({ workspaceId: deletedWorkspace }).first()).toBeUndefined();
    expect(await db("invoice_items").where({ workspaceId: deletedWorkspace }).first()).toBeUndefined();
    expect(await db("workspaceAITokenBudgets").where({ workspaceId: deletedWorkspace }).first()).toBeUndefined();
    expect(await db("invoiceCreationCancellations").where({ workspaceId: deletedWorkspace }).first()).toBeUndefined();
    expect(await db("invoiceIssuanceCancellations").where({ workspaceId: deletedWorkspace }).first()).toBeUndefined();
  }, 120_000);

  it("preserves shared invoices and tombstones when a teammate is deleted", async () => {
    const db = mocks.db!, userId = randomUUID(), email = `${userId}@example.test`;
    await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
    await db("users").insert({ id: userId, name: "Teammate fixture", email,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    await db("workspaceMemberships").insert({ workspaceId, userId, role: "admin" });
    await db("accounts").insert({ id: randomUUID(), userId, accountId: userId, providerId: "credential",
      password: "fixture", createdAt: new Date(), updatedAt: new Date() });
    await db("sessions").insert({ id: randomUUID(), userId, token: randomUUID(), expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(), updatedAt: new Date() });
    const identity = { userId, workspaceId };
    const input = { workspaceId, customerId, parentType: "customer", parentId: customerId,
      submissionId: randomUUID(), values: { ...values, details: { ...values.details, ownerId: userId } } };
    const invoice = await createInvoiceDraft(db, identity, permissionIds, input);
    const cancelledId = randomUUID();
    await resolveInvoiceDraftCreation(db, identity, permissionIds, { ...input, submissionId: cancelledId });
    await requestAccountDeletion(db, userId, workspaceId, email, async () => true);
    expect(await db("sessions").where({ userId }).first()).toBeUndefined();
    await processAccountDeletions(db);
    expect((await db("accountDeletionRequests").where({ userId }).first()).state).toBe("completed");
    expect(await db("users").where({ id: userId }).first()).toBeUndefined();
    expect(await db("invoices").where({ id: invoice.id }).first("ownerId", "createdBy")).toEqual({ ownerId: null, createdBy: null });
    expect(await db("invoiceCreationCancellations").where({ workspaceId, submissionId: cancelledId }).first("actorId")).toEqual({ actorId: null });
    expect(await db("workspaces").where({ id: workspaceId }).first("id")).toBeTruthy();
    await expect(db("users").insert({ id: userId, name: "Reused fixture", email: `${randomUUID()}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() })).rejects.toMatchObject({ code: "23505" });
  }, 120_000);

  it("reserves user identities atomically even after deletion", async () => {
    const db = mocks.db!, id = randomUUID();
    const fixture = (email: string) => ({ id, name: "Identity fixture", email,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    const results = await Promise.allSettled([
      db("users").insert(fixture(`${randomUUID()}@example.test`)),
      db("users").insert(fixture(`${randomUUID()}@example.test`)),
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    await db("users").where({ id }).delete();
    await expect(db.transaction(async trx => {
      await trx.raw("SET LOCAL ROLE ??", ["salesmora_web"]);
      await trx("users").insert(fixture(`${randomUUID()}@example.test`));
    })).rejects.toMatchObject({ code: "23505" });
    await expect(db("users").insert(fixture(`${randomUUID()}@example.test`))).rejects.toMatchObject({ code: "23505" });
    const updatedId = randomUUID(), replacementId = randomUUID();
    const updated = { ...fixture(`${randomUUID()}@example.test`), id: updatedId };
    await db("users").insert(updated);
    await db("users").where({ id: updatedId }).update({ id: replacementId });
    await db("users").where({ id: replacementId }).delete();
    for (const reserved of [updatedId, replacementId]) {
      await expect(db("users").insert({ ...updated, id: reserved, email: `${randomUUID()}@example.test` }))
        .rejects.toMatchObject({ code: "23505" });
    }
    const rolledBack = { ...updated, id: randomUUID(), email: `${randomUUID()}@example.test` };
    await expect(db.transaction(async trx => {
      await trx("users").insert(rolledBack);
      throw new Error("Rollback fixture");
    })).rejects.toThrow("Rollback fixture");
    await db("users").insert(rolledBack);
  }, 120_000);

  it("preserves response HTTP storage while the signed-out canonical page shows payment only", async () => {
    const db = mocks.db!;
    const responseWorkspace = randomUUID(), responseCustomer = randomUUID(), responseOwner = randomUUID();
    await db("users").insert({
      id: responseOwner, name: "Public response owner", email: `${responseOwner}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date(),
    });
    const identity = { userId: responseOwner, workspaceId: responseWorkspace };
    await db.transaction(async trx => {
      await trx("workspaces").insert({ id: responseWorkspace, ownerId: responseOwner, businessName: "Public response fixture",
        businessType: "test", postalCode: "", serviceRange: "" });
      await trx("workspaceMemberships").insert({ workspaceId: responseWorkspace, userId: responseOwner, role: "owner" });
      await initializeWorkspacePolicy(trx, identity);
      await trx("workspaceEstimateSettings").insert({ workspaceId: responseWorkspace, businessName: "Public response fixture",
        address: "123 Main Street", phone: "555-0100", replyToEmail: "billing@example.test", requireServiceAddress: false });
    });
    await db("customers").insert({ id: responseCustomer, workspaceId: responseWorkspace, name: "Customer", type: "person",
      companyName: "", email: "", phone: "", location: "", internalNotes: "" });
    await db.withSchema("admin").table("featureFlags").where({ id: "invoice.sharing.enabled" }).update({ enabled: true });
    vi.stubEnv("INVOICE_SHARING_ENABLED", "true");
    vi.stubEnv("RAILWAY_ENVIRONMENT_NAME", "staging");
    const draft = await createInvoiceDraft(db, identity, permissionIds, {
      workspaceId: responseWorkspace, customerId: responseCustomer, parentType: "customer", parentId: responseCustomer,
      submissionId: randomUUID(), values: { ...values,
        details: { ...values.details, name: "Public response fixture", recipientName: "Customer", ownerId: responseOwner },
        items: [{ description: "Repair", quantity: "1", unitPrice: "100", included: false, taxable: false }],
        terms: { ...values.terms, dueDate: "9999-12-31" }, paymentLink: "https://example.test/customer-payment",
      },
    });
    const query = { workspaceId: responseWorkspace, invoiceId: draft.id };
    const review = await readInvoiceIssuanceReview(db, identity, permissionIds, query);
    expect(review.reviewHash).not.toBeNull();
    const issued = await issueInvoice(db, identity, permissionIds, {
      ...query, expectedVersion: review.version, reviewHash: review.reviewHash!, submissionId: randomUUID(),
    });
    const link = await createInvoicePublicLink(db, identity, permissionIds, query);
    const route = { params: Promise.resolve({ token: link.token }) };
    const input = { expectedSnapshotHash: issued.snapshotHash, decision: "declined", reason: "Please review the scope." };
    const url = `https://app.example.test/api/public/invoices/${link.token}`;
    mocks.session.mockResolvedValue(null);
    const publicRead = await publicInvoiceRead(new Request(url), route);
    expect(publicRead.status).toBe(200);
    expect(await publicRead.json()).toMatchObject({ customerResponse: { status: "awaiting" }, paymentStatus: "unpaid" });
    const post = (body: unknown, origin = "https://app.example.test") => publicInvoiceResponse(
      new Request(`${url}/response`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify(body) }), route);
    expect((await post(input, "https://evil.example.test")).status).toBe(403);
    expect((await post({ ...input, reason: "a".repeat(2001) })).status).toBe(400);
    expect((await post({ ...input, reason: "a".repeat(16000) })).status).toBe(413);
    expect((await post({ ...input, expectedSnapshotHash: "0".repeat(64) })).status).toBe(409);
    const invalid = await publicInvoiceResponse(new Request(`${url}/response`, {
      method: "POST", headers: { Origin: "https://app.example.test" }, body: "{",
    }), route);
    expect(invalid.status).toBe(400);
    if (process.env.INVOICE_BROWSER_REHEARSAL === "1") {
      const origin = "http://127.0.0.1:6006";
      vi.stubEnv("BETTER_AUTH_URL", origin);
      const browser = await chromium.launch();
      const context = await browser.newContext();
      try {
        await context.route("**/api/public/invoices/**", async intercepted => {
          const incoming = intercepted.request(), incomingURL = new URL(incoming.url()), body = incoming.postData();
          const params = { params: Promise.resolve({ token: incomingURL.pathname.split("/")[4] }) };
          const realRequest = new Request(incoming.url(), { method: incoming.method(),
            headers: { ...incoming.headers(), origin }, ...(body === null ? {} : { body }) });
          const result = incoming.method() === "POST"
            ? await publicInvoiceResponse(realRequest, params) : await publicInvoiceRead(realRequest, params);
          await intercepted.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
        });
        const page = await context.newPage();
        const story = `${origin}/iframe.html?id=invoices-publicinvoicepage--browser-payment-rehearsal&viewMode=story&args=token:${link.token}`;
        await page.goto(story);
        await page.getByRole("heading", { name: "Payment status", exact: true }).waitFor();
        expect(await page.getByRole("button", { name: /accept|decline/i }).count()).toBe(0);
        expect(await page.getByRole("link", { name: /Open payment link/ }).getAttribute("href"))
          .toBe("https://example.test/customer-payment");
        expect(await page.getByRole("main").textContent()).not.toMatch(/accept|decline|customer response|awaiting response/i);
        const status = await page.getByRole("complementary", { name: "Invoice status" }).boundingBox();
        const paper = await page.getByRole("article").boundingBox();
        expect(status && paper && status.y + status.height <= paper.y).toBe(true);
        await page.reload();
        await page.getByRole("heading", { name: "Payment status", exact: true }).waitFor();
        expect(await page.getByText("Unpaid", { exact: true }).count()).toBe(1);
        expect(await page.getByRole("button", { name: /accept|decline/i }).count()).toBe(0);
        expect(await db("invoiceCustomerResponses").where(query).first()).toBeUndefined();
      } finally {
        await context.close();
        await browser.close();
        vi.stubEnv("BETTER_AUTH_URL", "https://app.example.test");
      }
    }
    const saved = await post(input);
    expect(saved.status).toBe(200);
    expect(saved.headers.get("cache-control")).toBe("private, no-store");
    expect(saved.headers.get("referrer-policy")).toBe("no-referrer");
    const result = await saved.json();
    expect(result).toMatchObject({ customerResponse: { status: "declined", reason: input.reason }, paymentStatus: "unpaid" });
    expect(JSON.stringify(result)).not.toContain("https://example.test/customer-payment");
    expect((await post({ ...input, decision: "accepted", reason: "" })).status).toBe(409);
    expect(Number((await db("invoiceCustomerResponses").where(query).count({ count: "*" }).first())?.count)).toBe(1);
    mocks.session.mockResolvedValue({ user: { id: responseOwner } });
    mocks.workspace.mockResolvedValue({ id: responseWorkspace, suspendedAt: null });
    try {
      const staff = await deliveryRead(new Request(`https://app.example.test/api/invoices/${draft.id}/delivery`),
        { params: Promise.resolve({ invoiceId: draft.id }) });
      expect(staff.status).toBe(200);
      expect(await staff.json()).toMatchObject({ customerResponse: { status: "declined", reason: input.reason },
        delivery: { state: "not-sent" } });
    } finally {
      mocks.session.mockResolvedValue({ user: { id: ownerId } });
      mocks.workspace.mockResolvedValue({ id: workspaceId, suspendedAt: null });
    }
    expect(await db("invoicePaymentEvents").where(query).first()).toBeUndefined();
    expect(await db("invoiceVoids").where(query).first()).toBeUndefined();
  }, 120_000);
});
