import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { permissionIds, type InvoiceDraftValues } from "@salesmora/contracts";
import { AuthorizationAccessError, initializeWorkspacePolicy, withWorkspaceAuthorization } from "../authorization/store";
import { createInvoiceDraft, InvoiceDraftConflictError } from "./drafts";
import { issueInvoice, readInvoiceIssuanceReview } from "./issuance";
import { createInvoicePublicLink, readPublicInvoice, respondToPublicInvoice, revokeInvoicePublicLink } from "./public-links";
import { readInvoiceDelivery } from "./delivery";
import { readInvoiceList } from "./list";
import { voidInvoice } from "./void";
import { readInvoiceReportWithAuthorityInTransaction } from "../reports/invoice-read";
import { readInvoiceCustomerDecision, recordInvoiceCustomerDecision } from "./customer-responses";

export async function checkInvoiceCustomerResponseService(db: Knex) {
  const workspaceId = randomUUID(), ownerId = randomUUID(), fieldId = randomUUID(), customerId = randomUUID();
  for (const id of [ownerId, fieldId]) await db("users").insert({
    id, name: "Response fixture", email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date(),
    termsVersion: "test", termsAcceptedAt: new Date(),
  });
  const owner = { userId: ownerId, workspaceId };
  await db.transaction(async trx => {
    await trx("workspaces").insert({ id: workspaceId, ownerId, businessName: "Response business",
      businessType: "test", postalCode: "", serviceRange: "" });
    await trx("workspaceMemberships").insert([{ workspaceId, userId: ownerId, role: "owner" },
      { workspaceId, userId: fieldId, role: "field" }]);
    await initializeWorkspacePolicy(trx, owner);
    await trx("workspaceEstimateSettings").insert({ workspaceId, businessName: "Response business",
      address: "123 Main Street", phone: "555-0100", replyToEmail: "billing@example.test", requireServiceAddress: false });
  });
  await db("customers").insert({ id: customerId, workspaceId, name: "Response customer", type: "person",
    companyName: "", email: "", phone: "", location: "", internalNotes: "" });
  await db.withSchema("admin").table("featureFlags").where({ id: "invoice.sharing.enabled" }).update({ enabled: true });
  const paymentLink = "https://example.test/response-payment";
  const values: InvoiceDraftValues = {
    details: { name: "Response invoice", recipientName: "Customer", recipientEmail: "customer@example.test", serviceAddress: "", ownerId },
    items: [{ description: "Service", quantity: "1", unitPrice: "100", taxable: false, included: false }],
    totals: { discount: { type: "none" }, taxRate: "0" },
    terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "9999-12-31" },
    scope: "", internalNotes: "PRIVATE", paymentLink,
  };
  const make = async (zero = false) => {
    const draft = await createInvoiceDraft(db, owner, permissionIds, {
      workspaceId, customerId, parentType: "customer", parentId: customerId, submissionId: randomUUID(),
      values: zero ? { ...values, totals: { ...values.totals, discount: { type: "percent", value: "100" } } } : values,
    });
    const query = { workspaceId, invoiceId: draft.id };
    const review = await readInvoiceIssuanceReview(db, owner, permissionIds, query);
    assert.ok(review.reviewHash);
    const issued = await issueInvoice(db, owner, permissionIds, {
      ...query, expectedVersion: review.version, reviewHash: review.reviewHash, submissionId: randomUUID(),
    });
    const link = await createInvoicePublicLink(db, owner, permissionIds, query);
    return { query, issued, token: link.token };
  };
  const accepted = await make(), declined = await make(), race = await make(), zero = await make(true), runtime = await make();
  const staffAccepted = await make(), staffDeclined = await make(), staffRace = await make(), staffVoided = await make();
  const key = `response-${workspaceId}`;
  const read = (token: string) => readPublicInvoice(db, token, key);
  const command = (snapshotHash: string, decision: "accepted" | "declined", reason = "") => ({
    expectedSnapshotHash: snapshotHash, decision, reason,
  });
  const staffCommand = (invoice: typeof staffAccepted, decision: "accepted" | "declined", reason = "") => ({
    ...invoice.query, ...command(invoice.issued.snapshotHash, decision, reason),
  });
  const beforeEstimates = await db("estimates").where({ workspaceId });
  const frozen = await db("invoiceIssuances").where({ workspaceId }).orderBy("invoiceId");
  const awaiting = await read(accepted.token);
  assert.equal(awaiting.state, "ready");
  if (awaiting.state !== "ready") throw new Error("The response fixture is unavailable.");
  assert.equal(awaiting.value.customerResponse.status, "awaiting");
  assert.equal(awaiting.value.paper.content.paymentLink, values.paymentLink);
  assert.equal((await readInvoiceDelivery(db, owner, permissionIds, accepted.query)).delivery.state, "not-sent");
  await assert.rejects(respondToPublicInvoice(db, accepted.token, key,
    command("0".repeat(64), "accepted")), InvoiceDraftConflictError);
  assert.deepEqual(await respondToPublicInvoice(db, accepted.token, key,
    command(accepted.issued.snapshotHash, "accepted"), async () => false), { state: "unavailable" });
  const acceptCommand = command(accepted.issued.snapshotHash, "accepted");
  const acceptedResults = await Promise.all([respondToPublicInvoice(db, accepted.token, key, acceptCommand),
    respondToPublicInvoice(db, accepted.token, key, acceptCommand)]);
  assert.deepEqual(acceptedResults[0], acceptedResults[1]);
  const acceptedRead = await read(accepted.token);
  assert.equal(acceptedRead.state, "ready");
  if (acceptedRead.state === "ready") {
    assert.equal(acceptedRead.value.customerResponse.status, "accepted");
    assert.equal(acceptedRead.value.paymentStatus, "unpaid");
    assert.equal(acceptedRead.value.paper.content.paymentLink, values.paymentLink);
  }
  const declineCommand = command(declined.issued.snapshotHash, "declined", "  Please review the scope.  ");
  await respondToPublicInvoice(db, declined.token, key, declineCommand);
  const declinedRead = await read(declined.token);
  assert.equal(declinedRead.state, "ready");
  if (declinedRead.state === "ready") {
    assert.equal(declinedRead.value.customerResponse.status, "declined");
    assert.equal(declinedRead.value.customerResponse.reason, "Please review the scope.");
    assert.equal(declinedRead.value.paymentStatus, "unpaid");
    assert.equal(JSON.stringify(declinedRead.value).includes(paymentLink), false);
  }
  assert.deepEqual(await respondToPublicInvoice(db, declined.token, key, declineCommand), declinedRead);
  await assert.rejects(respondToPublicInvoice(db, declined.token, key,
    command(declined.issued.snapshotHash, "declined", "Changed reason")), InvoiceDraftConflictError);
  const competing = await Promise.allSettled([
    respondToPublicInvoice(db, race.token, key, command(race.issued.snapshotHash, "accepted")),
    respondToPublicInvoice(db, race.token, key, command(race.issued.snapshotHash, "declined")),
  ]);
  assert.equal(competing.filter(result => result.status === "fulfilled").length, 1);
  const rejected = competing.find(result => result.status === "rejected");
  assert.ok(rejected?.status === "rejected" && rejected.reason instanceof InvoiceDraftConflictError);
  assert.equal(Number((await db("invoiceCustomerResponses").where(race.query).count({ count: "*" }).first())?.count), 1);
  await respondToPublicInvoice(db, zero.token, key, command(zero.issued.snapshotHash, "accepted"));
  const zeroRead = await read(zero.token);
  assert.ok(zeroRead.state === "ready" && zeroRead.value.paymentStatus === "no-payment-required");
  if (await db("pg_roles").where({ rolname: "salesmora_web" }).first()) {
    const runtimeResult = await db.transaction(async trx => {
      await trx.raw("SET LOCAL ROLE ??", ["salesmora_web"]);
      return respondToPublicInvoice(trx, runtime.token, key, command(runtime.issued.snapshotHash, "accepted"));
    });
    assert.equal(runtimeResult.state, "ready");
    await assert.rejects(db.transaction(async trx => {
      await trx.raw("SET LOCAL ROLE ??", ["salesmora_web"]);
      await trx("invoiceCustomerResponses").where(runtime.query).update({ decision: "declined" });
    }), (error: { code?: string }) => error.code === "42501");
  }
  await assert.rejects(readInvoiceDelivery(db, { ...owner, userId: fieldId }, permissionIds, declined.query), AuthorizationAccessError);
  const staff = await readInvoiceDelivery(db, owner, permissionIds, declined.query);
  assert.equal(staff.customerResponse?.status, "declined");
  assert.equal(staff.customerResponse?.reason, "Please review the scope.");
  const invoices = await readInvoiceList(db, owner, permissionIds,
    { workspaceId, view: "unpaid", search: "", parent: "all", page: 1, pageSize: 25 });
  assert.equal(invoices.rows.find(row => row.id === declined.query.invoiceId)?.customerResponse, "declined");
  assert.equal(invoices.rows.find(row => row.id === declined.query.invoiceId)?.status, "unpaid");
  const { today } = await db("workspaces").where({ id: workspaceId })
    .select(db.raw(`to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today`)).first<{ today: string }>() ?? {};
  assert.ok(today);
  const report = await withWorkspaceAuthorization(db, owner, permissionIds, false, (trx, context) =>
    readInvoiceReportWithAuthorityInTransaction(trx, context, {
      workspaceId, view: "invoiced", selected: "issued", period: { from: today, to: today }, page: 1, pageSize: 25,
    }));
  assert.ok(JSON.stringify(report).includes(declined.issued.number));
  assert.equal(await db("invoicePaymentEvents").where({ workspaceId }).first(), undefined);
  assert.equal(await db("invoiceVoids").where({ workspaceId }).first(), undefined);
  assert.deepEqual(await db("invoiceIssuances").where({ workspaceId }).orderBy("invoiceId"), frozen);
  assert.deepEqual(await db("estimates").where({ workspaceId }), beforeEstimates);
  assert.equal((await readInvoiceCustomerDecision(db, owner, permissionIds, staffAccepted.query)).canRecordResponse, true);
  const staffInput = staffCommand(staffAccepted, "accepted");
  await assert.rejects(recordInvoiceCustomerDecision(db, { ...owner, userId: fieldId }, permissionIds, staffInput), AuthorizationAccessError);
  await assert.rejects(recordInvoiceCustomerDecision(db, owner, permissionIds.filter(id => id !== "invoices.decide"), staffInput), AuthorizationAccessError);
  await assert.rejects(recordInvoiceCustomerDecision(db, owner, permissionIds, { ...staffInput, expectedSnapshotHash: "0".repeat(64) }), InvoiceDraftConflictError);
  const staffResults = await Promise.all([recordInvoiceCustomerDecision(db, owner, permissionIds, staffInput),
    recordInvoiceCustomerDecision(db, owner, permissionIds, staffInput)]);
  assert.deepEqual(staffResults[0], staffResults[1]);
  assert.deepEqual(staffResults[0].recordedBy, { source: "staff", name: "Response fixture" });
  const staffRow = await db("invoiceCustomerResponses").where(staffAccepted.query).first();
  assert.equal(staffRow.actorId, ownerId);
  assert.equal(staffRow.linkId, null);
  await assert.rejects(respondToPublicInvoice(db, staffAccepted.token, key, command(staffAccepted.issued.snapshotHash, "accepted")), InvoiceDraftConflictError);
  await assert.rejects(recordInvoiceCustomerDecision(db, owner, permissionIds, staffCommand(accepted, "accepted")), InvoiceDraftConflictError);
  await recordInvoiceCustomerDecision(db, owner, permissionIds, staffCommand(staffDeclined, "declined", "  Please fix this  "));
  await assert.rejects(recordInvoiceCustomerDecision(db, owner, permissionIds, staffCommand(staffDeclined, "declined", "Changed")), InvoiceDraftConflictError);
  const staffPublic = await read(staffDeclined.token);
  assert.ok(staffPublic.state === "ready" && staffPublic.value.customerResponse.status === "declined");
  assert.equal(JSON.stringify(staffPublic).includes(paymentLink), false);
  assert.equal(JSON.stringify(staffPublic).includes(ownerId), false);
  if (staffPublic.state === "ready") {
    assert.equal("recordedBy" in staffPublic.value, false);
    assert.deepEqual(Object.keys(staffPublic.value.customerResponse).sort(), ["reason", "respondedAt", "status"]);
  }
  const staffCompeting = await Promise.allSettled([
    recordInvoiceCustomerDecision(db, owner, permissionIds, staffCommand(staffRace, "accepted")),
    respondToPublicInvoice(db, staffRace.token, key, command(staffRace.issued.snapshotHash, "declined")),
  ]);
  assert.equal(staffCompeting.filter(result => result.status === "fulfilled").length, 1);
  const staffRejected = staffCompeting.find(result => result.status === "rejected");
  assert.ok(staffRejected?.status === "rejected" && staffRejected.reason instanceof InvoiceDraftConflictError);
  assert.equal(Number((await db("invoiceCustomerResponses").where(staffRace.query).count({ count: "*" }).first())?.count), 1);
  assert.equal(await db("invoicePaymentEvents").where({ workspaceId }).first(), undefined);
  assert.deepEqual(await db("invoiceIssuances").where({ workspaceId }).orderBy("invoiceId"), frozen);
  assert.deepEqual(await db("estimates").where({ workspaceId }), beforeEstimates);
  await voidInvoice(db, owner, permissionIds, { ...staffVoided.query, expectedSnapshotHash: staffVoided.issued.snapshotHash, reason: "Resolved" });
  assert.equal((await readInvoiceCustomerDecision(db, owner, permissionIds, staffVoided.query)).canRecordResponse, false);
  await assert.rejects(recordInvoiceCustomerDecision(db, owner, permissionIds, staffCommand(staffVoided, "accepted")));
  await revokeInvoicePublicLink(db, owner, permissionIds, declined.query);
  assert.deepEqual(await respondToPublicInvoice(db, declined.token, key, declineCommand), { state: "not-found" });
  const replacement = await createInvoicePublicLink(db, owner, permissionIds, declined.query);
  const replacementRead = await read(replacement.token);
  assert.ok(replacementRead.state === "ready" && replacementRead.value.customerResponse.status === "declined");
  assert.deepEqual(await respondToPublicInvoice(db, replacement.token, key, declineCommand), replacementRead);
  await voidInvoice(db, owner, permissionIds, { ...declined.query, expectedSnapshotHash: declined.issued.snapshotHash, reason: "Resolved" });
  assert.deepEqual(await read(replacement.token), { state: "not-found" });
  assert.deepEqual(await respondToPublicInvoice(db, replacement.token, key, declineCommand), { state: "not-found" });
  assert.deepEqual(await respondToPublicInvoice(db, "invalid", key, acceptCommand), { state: "not-found" });
}
