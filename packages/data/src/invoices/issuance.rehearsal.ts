import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { permissionIds, type InvoiceDraftValues } from "@salesmora/contracts";
import { createDefaultWorkspacePolicy } from "@salesmora/domain";
import { AuthorizationAccessError } from "../authorization/store";
import { createInvoiceDraft, InvoiceDraftConflictError, readInvoiceDraft, resolveInvoiceDraftCreation, updateInvoiceDraft } from "./drafts";
import { readInvoiceDraftList, readInvoiceList } from "./list";
import { mutateInvoicePayment } from "./payments";
import { voidInvoice } from "./void";
import {
  issueInvoice, InvoiceIssuanceCancelledError, readInvoiceIssuanceReview, readInvoiceIssuanceReviewLogo,
  readIssuedInvoice, readIssuedInvoiceLogo, resolveInvoiceIssuance,
  readInvoicePreview, readInvoicePreviewLogo,
} from "./issuance";
import {
  createInvoiceDelivery, processInvoiceEmails, readInvoiceDelivery,
} from "./delivery";
import {
  createInvoicePublicLink,
  readPublicInvoice,
  readPublicInvoiceLogo,
  revokeInvoicePublicLink,
  revokeInvoicePublicLinkInTransaction,
} from "./public-links";
import { publicLinkTokenHash, recoverPublicLinkToken } from "../public-link-token";
import { StorageAdapter } from "../files/storage-adapter";
import { encryptFile, serializeDekEnvelope, serializeFileCiphertext } from "../files/encryption";
import { FileStorageError, FileStore } from "../files/store";
import { processSlackDelivery, slackConnections, slackDeliveries } from "../integrations/slack-deliveries";
import { sealSlackWebhook, slackDeliveryConfig } from "../integrations/slack";

class FixtureStorage extends StorageAdapter {
  readonly objects = new Map<string, Buffer>();
  constructor() {
    super({ endpoint: "http://127.0.0.1:59000", bucket: "invoice-rehearsal", region: "us-east-1",
      accessKeyId: "local", secretAccessKey: "local" });
  }
  override async get(key: string) {
    const data = this.objects.get(key);
    if (!data) throw new Error("Invoice rehearsal file is missing.");
    return Buffer.from(data);
  }
  override async delete(key: string) {
    this.objects.delete(key);
  }
}

export async function checkInvoiceIssuanceService(db: Knex) {
  const workspaceId = randomUUID(), ownerId = randomUUID(), officeId = randomUUID(), fieldId = randomUUID();
  for (const id of [ownerId, officeId, fieldId]) await db("users").insert({
    id, name: "Issuance fixture", email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date(),
    termsVersion: "test", termsAcceptedAt: new Date(),
  });
  const policy = createDefaultWorkspacePolicy(workspaceId);
  for (const permission of ["invoices.read", "invoices.create", "invoices.update"] as const) {
    policy.grants.push({ role: "office", permission, scope: "workspace" });
  }
  await db.transaction(async trx => {
    await trx("workspaces").insert({ id: workspaceId, ownerId, businessName: "Fixture", businessType: "test", postalCode: "", serviceRange: "" });
    await trx("workspaceMemberships").insert([
      { workspaceId, userId: ownerId, role: "owner" }, { workspaceId, userId: officeId, role: "office" },
      { workspaceId, userId: fieldId, role: "field" },
    ]);
    await trx("workspacePolicies").insert({ workspaceId });
    await trx("workspaceRolePolicies").insert(policy.grants.map(grant => ({ workspaceId, ...grant })));
    await trx("workspaceEstimateSettings").insert({
      workspaceId, businessName: "Fixture business", address: "123 Main St", phone: "555-0100",
      replyToEmail: "office@example.test", requireServiceAddress: false,
    });
  });
  const customerId = randomUUID();
  await db("customers").insert({ id: customerId, workspaceId, name: "Customer", type: "person",
    companyName: "", email: "", phone: "", location: "", internalNotes: "" });
  const owner = { workspaceId, userId: ownerId }, office = { workspaceId, userId: officeId }, field = { workspaceId, userId: fieldId };
  const values: InvoiceDraftValues = {
    details: { name: "Repair", recipientName: "Customer", recipientEmail: "", serviceAddress: "", ownerId },
    items: [{ description: "Repair", quantity: "1", unitPrice: "100", taxable: false, included: false }],
    totals: { discount: { type: "none" }, taxRate: "0" },
    terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "9999-12-31" },
    scope: "Original scope", internalNotes: "PRIVATE", paymentLink: "https://example.test/pay",
  };
  const input = { workspaceId, customerId, parentType: "customer" as const, parentId: customerId,
    submissionId: randomUUID(), values };
  const create = (override: Partial<InvoiceDraftValues> = {}) => createInvoiceDraft(db, owner, permissionIds, {
    ...input, submissionId: randomUUID(), values: { ...values, ...override },
  });
  const first = await createInvoiceDraft(db, owner, permissionIds, input);
  const query = { workspaceId, invoiceId: first.id };
  const review = await readInvoiceIssuanceReview(db, owner, permissionIds, query);
  assert.equal(review.canIssue, true);
  assert.deepEqual(review.issues, []);
  assert.ok(review.paper && review.reviewHash);
  assert.equal(JSON.stringify(review.paper).includes("PRIVATE"), false);
  assert.equal(JSON.stringify(review.paper).includes("deposit"), false);
  const draftPreview = await readInvoicePreview(db, office,
    permissionIds.filter(id => id !== "estimates.read" && id !== "settings.business.read" && id !== "invoices.issue"), query);
  assert.equal(draftPreview.source.state, "draft");
  assert.equal(draftPreview.source.content.issueDate, "");
  assert.equal(draftPreview.source.content.dueDate, values.terms.dueDate);
  assert.equal(JSON.stringify(draftPreview).includes("PRIVATE"), false);
  await assert.rejects(readInvoicePreview(db, field, permissionIds, query), AuthorizationAccessError);
  await assert.rejects(readInvoicePreview(db, owner, permissionIds.filter(id => id !== "invoices.read"), query), AuthorizationAccessError);
  const command = { ...query, expectedVersion: review.version, reviewHash: review.reviewHash, submissionId: randomUUID() };
  assert.equal((await readInvoiceIssuanceReview(db, office, permissionIds, query)).canIssue, false);
  await assert.rejects(issueInvoice(db, office, permissionIds, command), AuthorizationAccessError);
  await assert.rejects(readInvoiceIssuanceReview(db, field, permissionIds, query), AuthorizationAccessError);
  await assert.rejects(issueInvoice(db, owner, permissionIds.filter(id => id !== "invoices.issue"), command), AuthorizationAccessError);
  await assert.rejects(issueInvoice(db, { ...owner, workspaceId: randomUUID() }, permissionIds, command), AuthorizationAccessError);
  await assert.rejects(issueInvoice(db, owner, permissionIds, { ...command, reviewHash: "0".repeat(64) }), InvoiceDraftConflictError);
  await db("workspaceEstimateSettings").where({ workspaceId }).update({ businessName: "Changed business" });
  await assert.rejects(issueInvoice(db, owner, permissionIds, command), InvoiceDraftConflictError);
  await db("workspaceEstimateSettings").where({ workspaceId }).update({ businessName: "Fixture business" });

  const issued = await Promise.all([issueInvoice(db, owner, permissionIds, command), issueInvoice(db, owner, permissionIds, command)]);
  assert.deepEqual(issued[0], issued[1]);
  assert.equal(issued[0].number, "INV-0001");
  const timezone = (await db("workspaces").where({ id: workspaceId }).first("timezone")).timezone;
  assert.equal(new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date(issued[0].issuedAt)), review.issueDate);
  await assert.rejects(issueInvoice(db, owner, permissionIds, { ...command, expectedVersion: 2 }), InvoiceDraftConflictError);
  await assert.rejects(readInvoiceDraft(db, owner, permissionIds, query), AuthorizationAccessError);
  await assert.rejects(updateInvoiceDraft(db, owner, permissionIds, { ...query, expectedVersion: 1, values }), AuthorizationAccessError);
  await assert.rejects(resolveInvoiceDraftCreation(db, owner, permissionIds, input), InvoiceDraftConflictError);
  await assert.rejects(createInvoiceDraft(db, owner, permissionIds, input), InvoiceDraftConflictError);
  assert.equal((await readInvoiceDraftList(db, owner, permissionIds,
    { workspaceId, search: "", parent: "all", page: 1, pageSize: 25 })).total, 0);
  await db("workspaceEstimateSettings").where({ workspaceId }).update({ businessName: "New business" });
  const saved = await readIssuedInvoice(db, owner, permissionIds, query);
  assert.equal(saved.paper.content.business.name, "Fixture business");
  assert.equal(saved.paper.content.scope, "Original scope");
  assert.equal(saved.paper.amounts.totalCents, 10000);
  const issuedPreview = await readInvoicePreview(db, owner, permissionIds, query);
  assert.equal(issuedPreview.source.state, "issued");
  assert.equal(issuedPreview.source.content.business.name, "Fixture business");
  assert.equal(issuedPreview.source.content.scope, "Original scope");
  assert.equal(JSON.stringify(issuedPreview).includes("PRIVATE"), false);
  await assert.rejects(readIssuedInvoice(db, field, permissionIds, query), AuthorizationAccessError);
  await assert.rejects(readIssuedInvoice(db, { ...owner, workspaceId: randomUUID() }, permissionIds, query), AuthorizationAccessError);
  const storage = new FixtureStorage();
  await assert.rejects(readIssuedInvoiceLogo(db, storage, owner, permissionIds, query), /logo is unavailable/);
  const originalSnapshot = (await db("invoiceIssuances").where(query).first("snapshot")).snapshot;
  await db("invoiceIssuances").where(query).update({
    snapshot: JSON.stringify({ ...originalSnapshot, amounts: { ...originalSnapshot.amounts, totalCents: 1 } }),
  });
  await assert.rejects(readIssuedInvoice(db, owner, permissionIds, query), /snapshot is unavailable or invalid/);
  await assert.rejects(readInvoicePreview(db, owner, permissionIds, query), /snapshot is unavailable or invalid/);
  await db("invoiceIssuances").where(query).update({ snapshot: JSON.stringify(originalSnapshot) });

  const invalid = await create({ terms: { ...values.terms, dueDate: "" } });
  const invalidQuery = { workspaceId, invoiceId: invalid.id };
  assert.deepEqual((await readInvoiceIssuanceReview(db, owner, permissionIds, invalidQuery)).issues, ["Choose a due date."]);
  assert.equal((await readInvoicePreview(db, owner, permissionIds, invalidQuery)).source.content.dueDate, "");
  const expired = await create({ terms: { ...values.terms, dueDate: "2000-01-01" } });
  assert.ok((await readInvoiceIssuanceReview(db, owner, permissionIds, { workspaceId, invoiceId: expired.id })).issues
    .some(issue => issue.includes("on or after")));
  const empty = await create({ items: [] });
  assert.ok((await readInvoiceIssuanceReview(db, owner, permissionIds, { workspaceId, invoiceId: empty.id })).issues.length);
  assert.deepEqual((await readInvoicePreview(db, owner, permissionIds, { workspaceId, invoiceId: empty.id })).source.content.items, []);
  await db("workspaceEstimateSettings").where({ workspaceId }).update({ requireServiceAddress: true });
  assert.ok((await readInvoiceIssuanceReview(db, owner, permissionIds, invalidQuery)).issues.length);
  const missingAddress = await readInvoiceIssuanceReview(db, owner, permissionIds, { workspaceId, invoiceId: empty.id });
  assert.ok(missingAddress.issues.some(issue => issue.includes("service address")));
  await db("workspaceEstimateSettings").where({ workspaceId }).update({ requireServiceAddress: false });

  const zero = await create({ totals: { discount: { type: "percent", value: "100" }, taxRate: "0" } });
  const zeroQuery = { workspaceId, invoiceId: zero.id };
  const ownerZeroReview = await readInvoiceIssuanceReview(db, owner, permissionIds, zeroQuery);
  assert.ok(ownerZeroReview.reviewHash);
  await assert.rejects(issueInvoice(db, owner, permissionIds, { ...zeroQuery, expectedVersion: ownerZeroReview.version,
    reviewHash: ownerZeroReview.reviewHash, submissionId: command.submissionId }), InvoiceDraftConflictError);
  await db("workspaceRolePolicies").insert({ workspaceId, role: "office", permission: "invoices.issue", scope: "workspace" });
  await assert.rejects(issueInvoice(db, office, permissionIds, command), InvoiceDraftConflictError);
  const zeroReview = await readInvoiceIssuanceReview(db, office, permissionIds, zeroQuery);
  assert.equal(zeroReview.paper?.amounts.totalCents, 0);
  assert.ok(zeroReview.reviewHash);
  const zeroCommand = { ...zeroQuery, expectedVersion: zeroReview.version, reviewHash: zeroReview.reviewHash, submissionId: randomUUID() };
  assert.equal((await issueInvoice(db, office, permissionIds, zeroCommand)).number, "INV-0002");
  const allInvoices = await readInvoiceList(db, owner, permissionIds, { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "all" });
  assert.equal(allInvoices.total, 5);
  assert.deepEqual(allInvoices.rows.find(row => row.id === first.id), {
    id: first.id, name: "Repair", customerName: "Customer", parent: { type: "customer", label: "Customer" },
    status: "unpaid", number: "INV-0001", delivery: "notSent", customerResponse: "awaiting", dueDate: "9999-12-31", totalCents: 10000,
  });
  assert.deepEqual(allInvoices.rows.find(row => row.id === zero.id), {
    id: zero.id, name: "Repair", customerName: "Customer", parent: { type: "customer", label: "Customer" },
    status: "noPaymentRequired", number: "INV-0002", delivery: "notSent", customerResponse: "awaiting", dueDate: "9999-12-31", totalCents: 0,
  });
  assert.equal((await readInvoiceList(db, owner, permissionIds,
    { workspaceId, search: "INV-0001", parent: "all", page: 1, pageSize: 25, view: "all" })).total, 1);
  assert.equal((await readInvoiceList(db, owner, permissionIds,
    { workspaceId, search: "Customer", parent: "all", page: 1, pageSize: 25, view: "unpaid" })).total, 1);
  assert.equal((await readInvoiceList(db, owner, permissionIds,
    { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "unpaid" })).total, 1);
  assert.equal((await readInvoiceList(db, owner, permissionIds,
    { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "sent" })).total, 0);
  assert.equal((await readInvoiceList(db, owner, permissionIds,
    { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "paid" })).total, 0);
  await assert.rejects(readInvoiceList(db, field, permissionIds,
    { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "all" }), AuthorizationAccessError);
  await assert.rejects(readInvoiceList(db, { ...owner, workspaceId: randomUUID() }, permissionIds,
    { workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "all" }), AuthorizationAccessError);
  await db("workspaceRolePolicies").where({ workspaceId, role: "office", permission: "invoices.issue" }).delete();
  await assert.rejects(issueInvoice(db, office, permissionIds, zeroCommand), AuthorizationAccessError);

  const race = await create();
  const raceQuery = { workspaceId, invoiceId: race.id };
  const raceReview = await readInvoiceIssuanceReview(db, owner, permissionIds, raceQuery);
  assert.ok(raceReview.reviewHash);
  const racing = await Promise.allSettled([
    issueInvoice(db, owner, permissionIds, { ...raceQuery, expectedVersion: 1, reviewHash: raceReview.reviewHash, submissionId: randomUUID() }),
    updateInvoiceDraft(db, owner, permissionIds, { ...raceQuery, expectedVersion: 1, values: { ...values, scope: "New scope" } }),
  ]);
  assert.equal(racing.filter(result => result.status === "fulfilled").length, 1);
  const raceIssued = await db("invoiceIssuances").where(raceQuery).first();
  if (raceIssued) assert.equal((await readIssuedInvoice(db, owner, permissionIds, raceQuery)).paper.content.scope, "Original scope");
  else assert.equal((await readInvoiceDraft(db, owner, permissionIds, raceQuery)).values.scope, "New scope");

  const staleDate = await create();
  const dateQuery = { workspaceId, invoiceId: staleDate.id };
  await db("workspaces").where({ id: workspaceId }).update({ timezone: "Etc/GMT+12" });
  const dateReview = await readInvoiceIssuanceReview(db, owner, permissionIds, dateQuery);
  assert.ok(dateReview.reviewHash);
  await db("workspaces").where({ id: workspaceId }).update({ timezone: "Etc/GMT-14" });
  const nextDate = await readInvoiceIssuanceReview(db, owner, permissionIds, dateQuery);
  assert.notEqual(dateReview.issueDate, nextDate.issueDate);
  await assert.rejects(issueInvoice(db, owner, permissionIds, {
    ...dateQuery, expectedVersion: 1, reviewHash: dateReview.reviewHash, submissionId: randomUUID(),
  }), InvoiceDraftConflictError);
  const counter = await db("workspaceInvoiceCounters").where({ workspaceId }).first("lastNumber");
  assert.equal(counter.lastNumber, raceIssued ? 3 : 2);

  const stale = await create();
  const staleQuery = { workspaceId, invoiceId: stale.id };
  const staleReview = await readInvoiceIssuanceReview(db, owner, permissionIds, staleQuery);
  assert.ok(staleReview.reviewHash);
  await updateInvoiceDraft(db, owner, permissionIds, { ...staleQuery, expectedVersion: 1, values: { ...values, scope: "Changed" } });
  await assert.rejects(issueInvoice(db, owner, permissionIds, {
    ...staleQuery, expectedVersion: 1, reviewHash: staleReview.reviewHash, submissionId: randomUUID(),
  }), InvoiceDraftConflictError);
  const changedReview = await readInvoiceIssuanceReview(db, owner, permissionIds, staleQuery);
  assert.ok(changedReview.reviewHash);
  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: db.fn.now() });
  await assert.rejects(issueInvoice(db, owner, permissionIds, {
    ...staleQuery, expectedVersion: changedReview.version, reviewHash: changedReview.reviewHash, submissionId: randomUUID(),
  }), /customer or linked record changed/i);
  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });

  const rollback = await create();
  const rollbackQuery = { workspaceId, invoiceId: rollback.id };
  const rollbackReview = await readInvoiceIssuanceReview(db, owner, permissionIds, rollbackQuery);
  assert.ok(rollbackReview.reviewHash);
  const rollbackCommand = { ...rollbackQuery, expectedVersion: rollbackReview.version,
    reviewHash: rollbackReview.reviewHash, submissionId: randomUUID() };
  const constraint = `issuance_rehearsal_${randomUUID().replaceAll("-", "")}`;
  try {
    await db.raw(db.raw('ALTER TABLE "invoiceIssuances" ADD CONSTRAINT ?? CHECK ("submissionId" <> ?::uuid)',
      [constraint, rollbackCommand.submissionId]).toQuery());
    await assert.rejects(issueInvoice(db, owner, permissionIds, rollbackCommand), { code: "23514" });
    assert.equal((await db("workspaceInvoiceCounters").where({ workspaceId }).first("lastNumber")).lastNumber, counter.lastNumber);
    assert.equal(await db("invoiceIssuances").where(rollbackQuery).first(), undefined);
  } finally {
    await db.raw('ALTER TABLE "invoiceIssuances" DROP CONSTRAINT IF EXISTS ??', [constraint]);
  }
  await db.transaction(async trx => {
    await trx.raw("SET LOCAL ROLE ??", ["salesmora_web"]);
    assert.equal((await issueInvoice(trx, owner, permissionIds, rollbackCommand)).number,
      `INV-${String(counter.lastNumber + 1).padStart(4, "0")}`);
    assert.equal((await readIssuedInvoice(trx, owner, permissionIds, rollbackQuery)).paper.content.scope, "Original scope");
    assert.equal((await readInvoicePreview(trx, owner, permissionIds, rollbackQuery)).source.state, "issued");
  });

  const pair = await Promise.all([create(), create()]);
  const commands = await Promise.all(pair.map(async draft => {
    const itemQuery = { workspaceId, invoiceId: draft.id };
    const itemReview = await readInvoiceIssuanceReview(db, owner, permissionIds, itemQuery);
    assert.ok(itemReview.reviewHash);
    return { ...itemQuery, expectedVersion: itemReview.version, reviewHash: itemReview.reviewHash, submissionId: randomUUID() };
  }));
  const numbers = (await Promise.all(commands.map(command => issueInvoice(db, owner, permissionIds, command))))
    .map(result => result.number).sort();
  assert.deepEqual(numbers, [counter.lastNumber + 2, counter.lastNumber + 3].map(n => `INV-${String(n).padStart(4, "0")}`));

  const otherWorkspaceId = randomUUID(), otherCustomerId = randomUUID(), otherOwnerId = randomUUID();
  const otherPolicy = createDefaultWorkspacePolicy(otherWorkspaceId);
  await db("users").insert({ id: otherOwnerId, name: "Other owner", email: `${otherOwnerId}@example.test`,
    createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
  await db.transaction(async trx => {
    await trx("workspaces").insert({ id: otherWorkspaceId, ownerId: otherOwnerId, businessName: "Other", businessType: "test", postalCode: "", serviceRange: "" });
    await trx("workspaceMemberships").insert({ workspaceId: otherWorkspaceId, userId: otherOwnerId, role: "owner" });
    await trx("workspacePolicies").insert({ workspaceId: otherWorkspaceId });
    await trx("workspaceRolePolicies").insert(otherPolicy.grants.map(grant => ({ workspaceId: otherWorkspaceId, ...grant })));
    await trx("workspaceEstimateSettings").insert({ workspaceId: otherWorkspaceId, businessName: "Other", address: "Street",
      phone: "555-0100", replyToEmail: "other@example.test", requireServiceAddress: false });
    await trx("customers").insert({ id: otherCustomerId, workspaceId: otherWorkspaceId, name: "Other customer", type: "person",
      companyName: "", email: "", phone: "", location: "", internalNotes: "" });
  });
  const otherOwner = { workspaceId: otherWorkspaceId, userId: otherOwnerId };
  await assert.rejects(readIssuedInvoice(db, otherOwner, permissionIds,
    { workspaceId: otherWorkspaceId, invoiceId: first.id }), AuthorizationAccessError);
  await assert.rejects(readInvoicePreview(db, otherOwner, permissionIds,
    { workspaceId: otherWorkspaceId, invoiceId: first.id }), AuthorizationAccessError);
  const otherDraft = await createInvoiceDraft(db, otherOwner, permissionIds, { ...input, workspaceId: otherWorkspaceId,
    customerId: otherCustomerId, parentId: otherCustomerId, submissionId: randomUUID(),
    values: { ...values, details: { ...values.details, ownerId: otherOwnerId } } });
  const otherQuery = { workspaceId: otherWorkspaceId, invoiceId: otherDraft.id };
  const otherReview = await readInvoiceIssuanceReview(db, otherOwner, permissionIds, otherQuery);
  assert.ok(otherReview.reviewHash);
  assert.equal((await issueInvoice(db, otherOwner, permissionIds, {
    ...otherQuery, expectedVersion: 1, reviewHash: otherReview.reviewHash, submissionId: randomUUID(),
  })).number, "INV-0001");

  const delayed = await create();
  const delayedQuery = { workspaceId, invoiceId: delayed.id };
  const delayedReview = await readInvoiceIssuanceReview(db, owner, permissionIds, delayedQuery);
  assert.ok(delayedReview.reviewHash);
  const delayedCommand = { ...delayedQuery, expectedVersion: delayedReview.version,
    reviewHash: delayedReview.reviewHash, submissionId: randomUUID() };
  let delayedIssue: ReturnType<typeof issueInvoice> | undefined;
  await db.transaction(async trx => {
    await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    delayedIssue = issueInvoice(db, owner, permissionIds, delayedCommand);
    assert.deepEqual(await resolveInvoiceIssuance(trx, owner, permissionIds, delayedCommand), { state: "cancelled" });
  });
  assert.ok(delayedIssue);
  await assert.rejects(delayedIssue, InvoiceIssuanceCancelledError);
  assert.deepEqual(await resolveInvoiceIssuance(db, owner, permissionIds, delayedCommand), { state: "cancelled" });
  await assert.rejects(resolveInvoiceIssuance(db, owner, permissionIds,
    { ...delayedCommand, expectedVersion: 2 }), InvoiceDraftConflictError);
  assert.deepEqual(await resolveInvoiceIssuance(db, owner, permissionIds.filter(id => id !== "invoices.issue"), delayedCommand),
    { state: "cancelled" });
  await assert.rejects(resolveInvoiceIssuance(db, owner, permissionIds.filter(id => id !== "invoices.read"), delayedCommand),
    AuthorizationAccessError);
  await assert.rejects(resolveInvoiceIssuance(db, field, permissionIds, delayedCommand), AuthorizationAccessError);
  await assert.rejects(resolveInvoiceIssuance(db, otherOwner, permissionIds, delayedCommand), AuthorizationAccessError);
  assert.deepEqual(await resolveInvoiceIssuance(db, office, permissionIds, delayedCommand), { state: "cancelled" });
  assert.equal((await db("invoiceIssuanceCancellations").where({
    workspaceId, submissionId: delayedCommand.submissionId,
  })).length, 2);
  const rolledBackCancellation = { ...delayedCommand, submissionId: randomUUID() };
  await assert.rejects(db.transaction(async trx => {
    await resolveInvoiceIssuance(trx, owner, permissionIds, rolledBackCancellation);
    throw new Error("Rollback cancellation");
  }), /Rollback cancellation/);
  assert.equal(await db("invoiceIssuanceCancellations").where({
    workspaceId, actorId: ownerId, submissionId: rolledBackCancellation.submissionId,
  }).first(), undefined);
  const winningCommand = { ...delayedCommand, submissionId: randomUUID() };
  let delayedResolution: ReturnType<typeof resolveInvoiceIssuance> | undefined;
  let winningResult: Awaited<ReturnType<typeof issueInvoice>> | undefined;
  await db.transaction(async trx => {
    await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    delayedResolution = resolveInvoiceIssuance(db, owner, permissionIds, winningCommand);
    winningResult = await issueInvoice(trx, owner, permissionIds, winningCommand);
  });
  assert.ok(delayedResolution && winningResult);
  assert.deepEqual(await delayedResolution, { state: "issued", result: winningResult });
  assert.deepEqual(await resolveInvoiceIssuance(db, owner, permissionIds.filter(id => id !== "invoices.issue"), winningCommand),
    { state: "issued", result: winningResult });

  const previousKey = process.env.FILE_MASTER_KEY;
  const previousURL = process.env.BETTER_AUTH_URL;
  const previousInvoiceEmailEnabled = process.env.INVOICE_EMAIL_ENABLED;
  process.env.FILE_MASTER_KEY = randomBytes(32).toString("base64");
  process.env.BETTER_AUTH_URL = "http://127.0.0.1:3000";
  process.env.INVOICE_EMAIL_ENABLED = "true";
  try {
    const logoId = randomUUID(), key = `fixture/${logoId}`, image = Buffer.from("fictional webp");
    const encrypted = encryptFile(image);
    storage.objects.set(key, serializeFileCiphertext(encrypted));
    await db("files").insert({ id: logoId, workspaceId, entityType: "estimate-business-profile-logo", entityId: workspaceId,
      uploadedByUserId: ownerId, name: "logo.webp", mimeType: "image/webp", sizeBytes: image.length, status: "ready",
      storageKey: key, encryptedDekB64: serializeDekEnvelope(encrypted).toString("base64"), categoryTag: "saved" });
    await db("workspaceEstimateSettings").where({ workspaceId }).update({ logoFileId: logoId });
    const logoDraft = await create();
    const logoQuery = { workspaceId, invoiceId: logoDraft.id };
    await db("files").where({ id: logoId }).update({ status: "failed" });
    const unavailableLogo = await readInvoiceIssuanceReview(db, owner, permissionIds, logoQuery);
    assert.ok(unavailableLogo.issues.some(issue => issue.includes("logo is unavailable")));
    assert.equal(unavailableLogo.reviewHash, null);
    await db("files").where({ id: logoId }).update({ status: "ready" });
    const logoPreviewQuery = { ...logoQuery, fileId: logoId };
    assert.equal((await readInvoicePreview(db, office, permissionIds, logoQuery)).source.content.business.logoPath,
      `/api/invoices/${logoDraft.id}/preview-logo/${logoId}`);
    assert.deepEqual(await readInvoicePreviewLogo(db, storage, office,
      permissionIds.filter(id => id !== "estimates.read" && id !== "settings.business.read"), logoPreviewQuery), image);
    await assert.rejects(readInvoicePreviewLogo(db, storage, field, permissionIds, logoPreviewQuery), AuthorizationAccessError);
    await assert.rejects(readInvoicePreviewLogo(db, storage, owner, permissionIds,
      { ...logoPreviewQuery, fileId: randomUUID() }), AuthorizationAccessError);
    const logoReview = await readInvoiceIssuanceReview(db, owner, permissionIds, logoQuery);
    assert.ok(logoReview.reviewHash);
    assert.equal(logoReview.paper?.content.business.logoPath,
      `/api/invoices/${logoDraft.id}/review-logo?version=${logoReview.version}&reviewHash=${logoReview.reviewHash}`);
    const logoReviewQuery = { ...logoQuery, version: logoReview.version, reviewHash: logoReview.reviewHash };
    assert.deepEqual(await readInvoiceIssuanceReviewLogo(db, storage, owner, permissionIds, logoReviewQuery), image);
    assert.deepEqual(await readInvoiceIssuanceReviewLogo(db, storage, office, permissionIds, logoReviewQuery), image);
    await assert.rejects(readInvoiceIssuanceReviewLogo(db, storage, owner, permissionIds,
      { ...logoReviewQuery, reviewHash: "0".repeat(64) }), InvoiceDraftConflictError);
    await assert.rejects(readInvoiceIssuanceReviewLogo(db, storage, field, permissionIds, logoReviewQuery), AuthorizationAccessError);
    await db("workspaceEstimateSettings").where({ workspaceId }).update({ logoFileId: null });
    await assert.rejects(readInvoicePreviewLogo(db, storage, owner, permissionIds, logoPreviewQuery), AuthorizationAccessError);
    await assert.rejects(readInvoiceIssuanceReviewLogo(db, storage, owner, permissionIds, logoReviewQuery), InvoiceDraftConflictError);
    await db("workspaceEstimateSettings").where({ workspaceId }).update({ logoFileId: logoId });
    await issueInvoice(db, owner, permissionIds, {
      ...logoQuery, expectedVersion: logoReview.version, reviewHash: logoReview.reviewHash, submissionId: randomUUID(),
    });
    await assert.rejects(readInvoicePreviewLogo(db, storage, owner, permissionIds, logoPreviewQuery), AuthorizationAccessError);
    await db("workspaceEstimateSettings").where({ workspaceId }).update({ logoFileId: null });
    assert.equal((await readIssuedInvoice(db, owner, permissionIds, logoQuery)).paper.content.business.logoPath,
      `/api/invoices/${logoDraft.id}/logo`);
    assert.deepEqual(await readIssuedInvoiceLogo(db, storage, owner, permissionIds, logoQuery), image);
    assert.deepEqual(await readIssuedInvoiceLogo(db, storage, office, permissionIds, logoQuery), image);
    await assert.rejects(new FileStore(db, storage).removeFile({ ...owner, permissions: {} }, logoId), FileStorageError);
    assert.deepEqual(await readIssuedInvoiceLogo(db, storage, owner, permissionIds, logoQuery), image);

    await db.withSchema("admin").table("featureFlags")
      .where({ id: "invoice.sharing.enabled" }).update({ enabled: true });
    const publicLink = await createInvoicePublicLink(db, owner, permissionIds, logoQuery);
    assert.equal(publicLink.state, "created");
    const linkRow = await db("invoicePublicLinks").where({
      workspaceId, invoiceId: logoDraft.id, linkVersion: 1,
    }).first();
    assert.equal(linkRow.tokenHash, publicLinkTokenHash(publicLink.token));
    assert.notEqual(linkRow.encryptedToken, publicLink.token);
    assert.equal(recoverPublicLinkToken(linkRow.encryptedToken, linkRow.tokenHash), publicLink.token);
    assert.equal("expiresAt" in await db("invoicePublicLinks").columnInfo(), false);
    assert.deepEqual(await createInvoicePublicLink(db, owner, permissionIds, logoQuery), {
      state: "active", token: publicLink.token, linkVersion: 1,
    });

    const issuedInvoice = await readIssuedInvoice(db, owner, permissionIds, logoQuery);
    const deliveryRequest = {
      ...logoQuery,
      expectedSnapshotHash: issuedInvoice.snapshotHash,
      recipientEmail: "recipient@example.test",
      submissionId: randomUUID(),
    };
    const deliveryRead = await readInvoiceDelivery(db, owner, permissionIds, logoQuery);
    assert.equal(deliveryRead.canSend, true);
    assert.equal(deliveryRead.canCreateLink, true);
    assert.equal(deliveryRead.publicLinkPath, `/i/${publicLink.token}`);
    assert.equal(deliveryRead.deliveryAvailable, true);
    assert.equal(deliveryRead.delivery.state, "not-sent");
    await assert.rejects(createInvoiceDelivery(db, office, permissionIds, deliveryRequest), AuthorizationAccessError);
    const queued = await createInvoiceDelivery(db, owner, permissionIds, deliveryRequest);
    assert.equal(queued.state, "queued");
    assert.deepEqual(await createInvoiceDelivery(db, owner, permissionIds, deliveryRequest), queued);
    await assert.rejects(createInvoiceDelivery(db, owner, permissionIds, {
      ...deliveryRequest,
      submissionId: randomUUID(),
    }), InvoiceDraftConflictError);
    const delivered: Array<{ token: string; to: string }> = [];
    assert.deepEqual(await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async mail => {
      delivered.push({ token: mail.token, to: mail.to });
      return { providerMessageId: "invoice-rehearsal-receipt" };
    }), { sent: 1, retryPending: 0, failed: 0 });
    assert.deepEqual(delivered, [{ token: publicLink.token, to: deliveryRequest.recipientEmail }]);
    assert.equal((await readInvoiceDelivery(db, owner, permissionIds, logoQuery)).delivery.state, "sent");
    const sentList = await readInvoiceList(db, owner, permissionIds, {
      workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view: "sent",
    });
    assert.equal(sentList.total, 1);
    assert.equal(sentList.rows[0]?.delivery, "sent");

    const officeSendUser = randomUUID();
    await db("users").insert({ id: officeSendUser, name: "Invoice sender", email: `${officeSendUser}@example.test`,
      createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
    await db("workspaceMemberships").insert({ workspaceId, userId: officeSendUser, role: "office" });
    await db("workspaceRolePolicies").insert({
      workspaceId, role: "office", permission: "invoices.send", scope: "workspace",
    });
    const officeIdentity = { workspaceId, userId: officeSendUser };
    const officeDeliveryRead = await readInvoiceDelivery(db, officeIdentity, permissionIds, logoQuery);
    assert.equal(officeDeliveryRead.canCreateLink, false);
    assert.equal(officeDeliveryRead.publicLinkPath, null);
    await assert.rejects(
      createInvoicePublicLink(db, officeIdentity, permissionIds, logoQuery),
      AuthorizationAccessError,
    );
    const officeInvoiceQuery = { workspaceId, invoiceId: first.id };
    const officeInvoice = await readIssuedInvoice(db, owner, permissionIds, officeInvoiceQuery);
    const officeDeliveryRequest = {
      ...officeInvoiceQuery,
      expectedSnapshotHash: officeInvoice.snapshotHash,
      recipientEmail: "office-recipient@example.test",
      submissionId: randomUUID(),
    };
    const officeDelivery = await createInvoiceDelivery(db, {
      workspaceId, userId: officeSendUser,
    }, permissionIds, officeDeliveryRequest);
    assert.equal(officeDelivery.state, "queued");
    await db("workspaceRolePolicies").where({
      workspaceId, role: "office", permission: "invoices.send",
    }).delete();
    let officeSendCalled = false;
    assert.deepEqual(await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async () => {
      officeSendCalled = true;
      return { providerMessageId: "unexpected-invoice-rehearsal-receipt" };
    }), { sent: 0, retryPending: 0, failed: 1 });
    assert.equal(officeSendCalled, false);
    const revokedSender = await db("invoiceDeliveries").where({
      workspaceId, id: officeDelivery.deliveryId,
    }).first("status", "failureCode");
    assert.equal(revokedSender.status, "failed");
    assert.equal(revokedSender.failureCode, "authorization");

    const retryRequest = { ...deliveryRequest, submissionId: randomUUID() };
    const retryQueued = await createInvoiceDelivery(db, owner, permissionIds, retryRequest);
    assert.equal(retryQueued.state, "queued");
    assert.deepEqual(await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async () => {
      throw new Error("PRIVATE recipient and provider details");
    }), { sent: 0, retryPending: 1, failed: 0 });
    await db("invoiceDeliveries").where({ id: retryQueued.deliveryId }).update({
      nextAttemptAt: db.raw("clock_timestamp() - interval '1 second'"),
    });
    assert.deepEqual(await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async mail => {
      assert.equal(mail.token, publicLink.token);
      return { providerMessageId: "invoice-rehearsal-retry-receipt" };
    }), { sent: 1, retryPending: 0, failed: 0 });

    const failingRequest = { ...deliveryRequest, submissionId: randomUUID() };
    const failingQueue = await createInvoiceDelivery(db, owner, permissionIds, failingRequest);
    const slackEnvironment = { BETTER_AUTH_URL: "https://salesmora.example.test", SLACK_INTEGRATION_ENABLED: "true",
      SLACK_INTEGRATION_ENCRYPTION_KEY: randomBytes(32).toString("base64") };
    const previousSlack = Object.keys(slackEnvironment).map(key => [key, process.env[key]] as const);
    const priorOverride = await db("workspaces").where({ id: workspaceId }).first("planOverride", "planOverrideEndsAt", "planOverrideReason", "planOverrideId");
    try {
      Object.assign(process.env, slackEnvironment);
      const slack = slackDeliveryConfig(process.env)!;
      await db("workspaces").where({ id: workspaceId }).update({ planOverride: "standard", planOverrideEndsAt: new Date(Date.now() + 86_400_000),
        planOverrideReason: "Fictional Slack invoice fixture", planOverrideId: randomUUID() });
      await db(slackConnections).insert({ workspaceId, revision: randomUUID(), teamName: "Fixture Slack", channelId: "C1234",
        channelName: "#test", enabled: true, alertKinds: JSON.stringify(["invoice-email-failed"]),
        credential: sealSlackWebhook(slack, workspaceId, "https://hooks.slack.com/services/T1234/B1234/fixture") });
      for (let attempt = 1; attempt <= 5; attempt++) {
        const expected = attempt === 5
          ? { sent: 0, retryPending: 0, failed: 1 }
          : { sent: 0, retryPending: 1, failed: 0 };
        assert.deepEqual(await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async () => {
          throw new Error("PRIVATE recipient and provider details");
        }), expected);
        const alerts = await db(slackDeliveries).where({ workspaceId, kind: "invoice-email-failed", sourceKey: failingQueue.deliveryId });
        assert.equal(alerts.length, attempt === 5 ? 1 : 0);
        if (attempt < 5) await db("invoiceDeliveries").where({ id: failingQueue.deliveryId }).update({
          nextAttemptAt: db.raw("clock_timestamp() - interval '1 second'"),
        });
      }
      await processSlackDelivery(db, slack, async (_webhook, text) => {
        assert.match(text, /Invoice email delivery failed · INV-\d+/);
        assert.ok(text.includes(`/invoices/${logoQuery.invoiceId}?workspace=${workspaceId}`));
        assert.doesNotMatch(text, /PRIVATE|@example\.test/);
        return { status: "sent" };
      });
    } finally {
      for (const [key, value] of previousSlack) if (value === undefined) delete process.env[key]; else process.env[key] = value;
      await db(slackConnections).where({ workspaceId }).delete();
      await db("workspaces").where({ id: workspaceId }).update(priorOverride);
    }
    const failedDelivery = await readInvoiceDelivery(db, owner, permissionIds, logoQuery);
    assert.equal(failedDelivery.delivery.state, "failed");
    assert.equal(failedDelivery.delivery.failureMessage,
      "The email could not be sent within the retry window. Review the recipient before trying again.");
    assert.equal(failedDelivery.delivery.failureMessage?.includes("PRIVATE"), false);
    const manualRetry = await createInvoiceDelivery(db, owner, permissionIds, {
      ...deliveryRequest,
      submissionId: randomUUID(),
    });
    assert.equal(manualRetry.state, "queued");
    assert.deepEqual(await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async () => ({
      providerMessageId: "invoice-rehearsal-manual-retry-receipt",
    })), { sent: 1, retryPending: 0, failed: 0 });
    assert.equal((await readInvoiceDelivery(db, owner, permissionIds, logoQuery)).delivery.state, "sent");

    await db("invoicePublicLinks").where({ id: linkRow.id }).update({
      createdAt: db.raw(`clock_timestamp() - interval '100 years'`),
    });
    const publicRead = await readPublicInvoice(db, publicLink.token, "invoice-rehearsal", async () => true);
    assert.equal(publicRead.state, "ready");
    if (publicRead.state === "ready") {
      assert.equal(publicRead.value.paper.number,
        (await readIssuedInvoice(db, owner, permissionIds, logoQuery)).paper.content.number);
      assert.equal(publicRead.value.paymentStatus, "unpaid");
      assert.equal(publicRead.value.paper.content.business.logoPath,
        `/api/public/invoices/${publicLink.token}/logo`);
      assert.equal(JSON.stringify(publicRead.value).includes("PRIVATE"), false);
      assert.equal(JSON.stringify(publicRead.value).includes("tokenHash"), false);
    }
    assert.deepEqual(
      await readPublicInvoiceLogo(db, storage, publicLink.token, "invoice-logo-rehearsal", async () => true),
      { state: "ready", image },
    );
    const viewed = await db("invoicePublicLinks").where({ id: linkRow.id }).first();
    assert.equal(viewed.viewCount, 1);
    assert.ok(viewed.firstViewedAt);
    assert.ok(viewed.lastViewedAt);

    const recorded = await mutateInvoicePayment(db, owner, permissionIds, {
      ...logoQuery, expectedSnapshotHash: issuedInvoice.snapshotHash,
      action: "record", paymentDate: "2026-01-01",
    });
    const paidPublic = await readPublicInvoice(db, publicLink.token, "invoice-payment-rehearsal", async () => true);
    assert.equal(paidPublic.state, "ready");
    if (paidPublic.state === "ready") assert.equal(paidPublic.value.paymentStatus, "paid");
    await mutateInvoicePayment(db, owner, permissionIds, {
      ...logoQuery, expectedSnapshotHash: issuedInvoice.snapshotHash,
      action: "reverse", expectedPaymentId: recorded.eventId, reason: "Rehearsal correction",
    });
    const reversedPublic = await readPublicInvoice(db, publicLink.token, "invoice-payment-rehearsal", async () => true);
    assert.equal(reversedPublic.state, "ready");
    if (reversedPublic.state === "ready") assert.equal(reversedPublic.value.paymentStatus, "unpaid");

    const activeAgain = await createInvoicePublicLink(db, owner, permissionIds, logoQuery);
    assert.deepEqual(activeAgain, { state: "active", token: publicLink.token, linkVersion: 1 });
    const revokedRequest = { ...deliveryRequest, submissionId: randomUUID() };
    const revokedQueue = await createInvoiceDelivery(db, owner, permissionIds, revokedRequest);
    assert.equal(revokedQueue.state, "queued");
    assert.deepEqual(await revokeInvoicePublicLink(db, owner, permissionIds, logoQuery), { revoked: true });
    let revokedSendCalled = false;
    assert.deepEqual(await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async () => {
      revokedSendCalled = true;
      return { providerMessageId: "unexpected-invoice-rehearsal-receipt" };
    }), { sent: 0, retryPending: 0, failed: 1 });
    assert.equal(revokedSendCalled, false);
    const revokedDelivery = await db("invoiceDeliveries").where({
      workspaceId, id: revokedQueue.deliveryId,
    }).first("status", "failureCode");
    assert.equal(revokedDelivery.status, "failed");
    assert.equal(revokedDelivery.failureCode, "inactive");
    const revoked = await db("invoicePublicLinks").where({ id: linkRow.id }).first();
    assert.ok(revoked.revokedAt);
    assert.equal(revoked.encryptedToken, null);
    assert.deepEqual(await readPublicInvoice(db, publicLink.token, "invoice-rehearsal", async () => true),
      { state: "not-found" });

    const replacementLink = await createInvoicePublicLink(db, owner, permissionIds, logoQuery);
    assert.equal(replacementLink.state, "created");
    assert.equal(replacementLink.linkVersion, 2);
    assert.notEqual(replacementLink.token, publicLink.token);
    await db.transaction(async trx => {
      assert.equal(
        await revokeInvoicePublicLinkInTransaction(trx, workspaceId, logoDraft.id),
        true,
      );
    });
    assert.deepEqual(await readPublicInvoice(db, replacementLink.token, "invoice-rehearsal", async () => true),
      { state: "not-found" });

    const voidedLink = await createInvoicePublicLink(db, owner, permissionIds, logoQuery);
    assert.equal(voidedLink.linkVersion, 3);
    await db.transaction(async trx => {
      await trx("workspaces").where({ id: workspaceId }).update({ deletionRequestedAt: trx.fn.now() });
    });
    assert.deepEqual(await readPublicInvoice(db, voidedLink.token, "invoice-rehearsal", async () => true),
      { state: "not-found" });
    await db("workspaces").where({ id: workspaceId }).update({ deletionRequestedAt: null });

    const pendingVoid = await createInvoiceDelivery(db, owner, permissionIds, {
      ...deliveryRequest, submissionId: randomUUID(),
    });
    await voidInvoice(db, owner, permissionIds, {
      ...logoQuery, expectedSnapshotHash: issuedInvoice.snapshotHash, reason: "Duplicate",
    });
    const voidDelivery = await db("invoiceDeliveries").where({ id: pendingVoid.deliveryId }).first();
    assert.equal(voidDelivery.status, "failed");
    assert.equal(voidDelivery.failureCode, "inactive");
    const voidDeliveryRead = await readInvoiceDelivery(db, owner, permissionIds, logoQuery);
    assert.equal(voidDeliveryRead.canSend, false);
    assert.equal(voidDeliveryRead.canCreateLink, false);
    assert.equal(voidDeliveryRead.deliveryAvailable, false);
    assert.equal(voidDeliveryRead.publicLinkPath, null);
    assert.deepEqual(await readPublicInvoice(db, voidedLink.token, "invoice-void-rehearsal", async () => true),
      { state: "not-found" });
    await assert.rejects(createInvoicePublicLink(db, owner, permissionIds, logoQuery), /void invoice cannot be shared/);
    await assert.rejects(createInvoiceDelivery(db, owner, permissionIds, {
      ...deliveryRequest, submissionId: randomUUID(),
    }), /void invoice cannot be sent/);
    let voidSendCalled = false;
    await processInvoiceEmails(db, ["invoices.read", "invoices.send"], async () => {
      voidSendCalled = true;
      return { providerMessageId: "unexpected-void-send" };
    });
    assert.equal(voidSendCalled, false);
    assert.ok((await db("invoiceDeliveries").where({ workspaceId, invoiceId: logoDraft.id, status: "sent" })).length);

    const raceDraft = await create();
    const raceQuery = { workspaceId, invoiceId: raceDraft.id };
    const raceReview = await readInvoiceIssuanceReview(db, owner, permissionIds, raceQuery);
    assert.ok(raceReview.reviewHash);
    const raceIssuance = await issueInvoice(db, owner, permissionIds, {
      ...raceQuery, expectedVersion: raceReview.version, reviewHash: raceReview.reviewHash, submissionId: randomUUID(),
    });
    await createInvoiceDelivery(db, owner, permissionIds, {
      ...raceQuery, expectedSnapshotHash: raceIssuance.snapshotHash,
      recipientEmail: "race@example.test", submissionId: randomUUID(),
    });
    let startTransport!: () => void;
    let releaseTransport!: () => void;
    const started = new Promise<void>(resolve => { startTransport = resolve; });
    const release = new Promise<void>(resolve => { releaseTransport = resolve; });
    const order: string[] = [];
    const worker = processInvoiceEmails(db, ["invoices.read", "invoices.send"], async () => {
      startTransport();
      await release;
      order.push("sent");
      return { providerMessageId: "race-receipt" };
    });
    await started;
    const voiding = voidInvoice(db, owner, permissionIds, {
      ...raceQuery, expectedSnapshotHash: raceIssuance.snapshotHash, reason: "Duplicate",
    }).then(() => { order.push("voided"); });
    try {
      await new Promise(resolve => setTimeout(resolve, 50));
      assert.deepEqual(order, []);
    } finally {
      releaseTransport();
    }
    await Promise.all([worker, voiding]);
    assert.deepEqual(order, ["sent", "voided"]);

    await db("files").where({ id: logoId }).update({ deletedAt: db.fn.now() });
    await assert.rejects(readIssuedInvoiceLogo(db, storage, owner, permissionIds, logoQuery), /logo is unavailable/);
    const stagedId = randomUUID(), stagedKey = `fixture/${stagedId}`;
    storage.objects.set(stagedKey, serializeFileCiphertext(encrypted));
    await db("files").insert({ id: stagedId, workspaceId, entityType: "estimate-business-profile-logo", entityId: workspaceId,
      uploadedByUserId: ownerId, name: "staged.webp", mimeType: "image/webp", sizeBytes: image.length, status: "ready",
      storageKey: stagedKey, encryptedDekB64: serializeDekEnvelope(encrypted).toString("base64"), categoryTag: "staged" });
    await new FileStore(db, storage).removeFile({ ...owner, permissions: {} }, stagedId);
    assert.ok((await db("files").where({ id: stagedId }).first("deletedAt")).deletedAt);
    assert.equal(storage.objects.has(stagedKey), false);
  } finally {
    if (previousKey === undefined) delete process.env.FILE_MASTER_KEY;
    else process.env.FILE_MASTER_KEY = previousKey;
    if (previousURL === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previousURL;
    if (previousInvoiceEmailEnabled === undefined) delete process.env.INVOICE_EMAIL_ENABLED;
    else process.env.INVOICE_EMAIL_ENABLED = previousInvoiceEmailEnabled;
  }
}
