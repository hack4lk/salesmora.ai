import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";
import { permissionIds, type AIReadAuthority, type EstimateChangeOrderDraft, type EstimateChangeOrderLine, type EstimateSnapshotPaperContent } from "@salesmora/contracts";
import { createDefaultWorkspacePolicy, estimateSharingAmounts } from "@salesmora/domain";
import { AuthorizationAccessError } from "../authorization/store";
import { migrateFreshBaseline } from "../baseline-runner";
import { createDatabase } from "../database";
import { readInvoiceChangeOrderBillingReview } from "../invoices/change-order-billing";
import { confirmInvoiceChangeOrderCoverage, InvoiceChangeOrderCoverageError } from "../invoices/change-order-coverage";
import { convertEstimateToInvoiceDraft, readInvoiceConversionReview } from "../invoices/conversion";
import { readInvoiceDraft, updateInvoiceDraft } from "../invoices/drafts";
import { issueInvoice, readInvoiceIssuanceReview } from "../invoices/issuance";
import { mutateInvoicePayment, readInvoicePayment } from "../invoices/payments";
import { createEstimateChangeOrderDraft, readEstimateChangeOrderContext, updateEstimateChangeOrderDraft } from "./change-order-drafts";
import { readEstimateChangeOrderDecisionHistory, readEstimateChangeOrderDecisionReview, recordEstimateChangeOrderDecision } from "./change-order-decisions";
import { readEstimateChangeOrderCustomerLink, readEstimateChangeOrderReview, readPublicEstimateChangeOrder, shareEstimateChangeOrder } from "./change-order-sharing";
import { EstimateChangeOrderConflictError } from "./change-order-context";
import { processEstimateChangeOrderEmails } from "./change-order-delivery";
import { readEstimateChangeOrderList } from "./change-order-list";
import { recordEstimateDecision } from "./decisions";
import { setEstimateArchived } from "./lifecycle";
import { estimateSnapshotHash } from "./sharing-paper";
import { createAIChangeOrderDraft, listAIEstimateChangeOrders, readAIChangeOrder, readAIInvoiceChangeOrders,
  reviewAIChangeOrderAction, updateAIChangeOrderDraft } from "./ai-change-orders";

const env = fileURLToPath(new URL("../../../../.env.local", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const connection = process.env.TEST_DATABASE_URL;
if (!connection || connection === process.env.DATABASE_URL || !new URL(connection).pathname.endsWith("_test") ||
    !["localhost", "127.0.0.1"].includes(new URL(connection).hostname)) {
  throw new Error("Use the isolated local test database.");
}

const database = `estimate_change_order_${randomUUID().replaceAll("-", "")}_test`;
const isolated = new URL(connection);
isolated.pathname = `/${database}`;
const owner = createDatabase(connection);
const db = createDatabase(isolated.toString());
const changeOrderMigration = "202612270001_estimate_change_orders.ts";
let created = false;

async function exerciseChangeOrders() {
  const userId = randomUUID(), workspaceId = randomUUID(), customerId = randomUUID();
  const estimateId = randomUUID(), snapshotId = randomUUID();
  const actor = { userId, workspaceId };
  const scope = { workspaceId, estimateId };
  await db("users").insert({ id: userId, name: "Change order fixture", email: "staff@example.test",
    createdAt: new Date(), updatedAt: new Date(), termsVersion: "test", termsAcceptedAt: new Date() });
  await db.transaction(async trx => {
    await trx("workspaces").insert({ id: workspaceId, ownerId: userId, businessName: "Business",
      businessType: "test", postalCode: "", serviceRange: "", timezone: "America/New_York" });
    await trx("workspaceMemberships").insert({ workspaceId, userId, role: "owner" });
    await trx("workspacePolicies").insert({ workspaceId });
    await trx("workspaceRolePolicies").insert(createDefaultWorkspacePolicy(workspaceId).grants.map(grant => ({ workspaceId, ...grant })));
    await trx("workspaceEstimateSettings").insert({ workspaceId, businessName: "Fixture business", address: "123 Main St",
      phone: "555-0100", replyToEmail: "office@example.test", requireServiceAddress: false });
  });
  await db("customers").insert({ id: customerId, workspaceId, name: "Customer", type: "person",
    companyName: "", email: "", phone: "", location: "", internalNotes: "" });
  const [{ estimateNumber, revision }] = await db("estimates").insert({
    id: estimateId, workspaceId, customerId, status: "accepted", name: "Original work", parentType: "customer",
    version: 2, acceptedTotalCents: 40000,
  }).returning<{ estimateNumber: number; revision: number }[]>(["estimateNumber", "revision"]);
  const content: EstimateSnapshotPaperContent = {
    number: `EST-${String(estimateNumber).padStart(4, "0")}`, revision, name: "Original work",
    business: { name: "Business", address: "Street", phone: "123", email: "business@example.test",
      licenseLine: "", logoPath: null, requireServiceAddress: true },
    recipientName: "Frozen customer", recipientEmail: "customer@example.test", serviceAddress: "Frozen address",
    estimateDate: "2026-01-01", validUntil: "2026-12-30", preparedBy: "Staff", relatedRecord: "",
    scope: "Original scope", message: "", paymentTerms: "", termsNote: "",
    items: [{ description: "Repair", quantity: "10", unitPrice: "50", taxable: false, included: false, unit: "hours" }],
    discount: { type: "amount", value: "100" }, taxRate: "0",
    deposit: { type: "amount", value: "300" }, paymentLink: "https://example.test/payment",
  };
  const amounts = estimateSharingAmounts(content);
  assert.ok(amounts);
  const originalPaper = { formatVersion: 1 as const, content, amounts };
  const originalHash = estimateSnapshotHash(originalPaper);
  await db("estimate_snapshots").insert({ ...scope, id: snapshotId,
    content: JSON.stringify(originalPaper), contentHash: originalHash });
  await db("estimate_decisions").insert({ ...scope, id: randomUUID(), snapshotId, estimateVersion: 2,
    outcome: "accepted", decisionDate: "2026-01-02", channel: "email", note: "", snapshotTotalCents: 40000, actorId: userId });
  const originalEstimate = await db("estimates").where({ workspaceId, id: estimateId }).first();
  const originalDecisions = await db("estimate_decisions").where(scope);
  const applied = (await migrateFreshBaseline(db))[1];
  assert.ok(applied.includes(changeOrderMigration));
  assert.ok(applied.includes("202612270002_estimate_change_order_decisions.ts"));
  assert.ok(applied.includes("202612270003_invoice_change_order_coverage.ts"));
  assert.ok(applied.includes("202612280001_estimate_change_order_email.ts"));
  assert.deepEqual((await migrateFreshBaseline(db))[1], []);
  const context = await readEstimateChangeOrderContext(db, actor, permissionIds, estimateId);
  assert.equal(context.canCreate, true);
  const line = { id: randomUUID(), kind: "remove" as const, sourceItemId: context.agreement.items[0].id, affectedQuantity: "9" };
  const draft: EstimateChangeOrderDraft = { basis: context.agreement.basis, title: "", reason: "", scope: "",
    validUntil: "", internalNotes: "Private staff notes", lines: [] };
  const create = { ...scope, submissionId: randomUUID(), draft };
  await assert.rejects(createEstimateChangeOrderDraft(db, actor, permissionIds.filter(id => id !== "estimates.create"), create),
    AuthorizationAccessError);
  await assert.rejects(createEstimateChangeOrderDraft(db, actor, permissionIds, { ...create, workspaceId: randomUUID() }),
    AuthorizationAccessError);
  await assert.rejects(readEstimateChangeOrderContext(db, actor, permissionIds.filter(id => id !== "customers.read"), estimateId),
    AuthorizationAccessError);
  const requests = [create, { ...create, submissionId: randomUUID() }];
  const creates = await Promise.allSettled(requests.map(request => createEstimateChangeOrderDraft(db, actor, permissionIds, request)));
  const createdIndex = creates.findIndex(result => result.status === "fulfilled");
  const successfulCreate = creates[createdIndex];
  assert.equal(successfulCreate?.status, "fulfilled");
  const createdOrder = successfulCreate.value;
  assert.equal(creates.filter(result => result.status === "fulfilled").length, 1);
  const refusedCreate = creates.find(result => result.status === "rejected");
  assert.ok(refusedCreate?.reason instanceof EstimateChangeOrderConflictError);
  const { orderId } = createdOrder;
  const ref = { estimateNumber: content.number, revision };
  const authority: AIReadAuthority = { sub: userId, workspace: workspaceId, grants: {
    "leads.read": "workspace", "estimates.read": "workspace", "estimates.changeOrders.detail": "workspace",
    "estimates.changeOrders.create": "workspace", "estimates.changeOrders.update": "workspace",
    "estimates.changeOrders.handoff": "workspace", "invoices.read": "workspace", "invoices.changeOrders.detail": "workspace",
  } };
  await assert.rejects(listAIEstimateChangeOrders(db, { ...authority, grants: { "leads.read": "workspace", "estimates.read": "workspace" } },
    permissionIds, ref), AuthorizationAccessError);
  await assert.rejects(listAIEstimateChangeOrders(db, { ...authority, grants: { ...authority.grants,
    "estimates.changeOrders.detail": "assigned_job" } }, permissionIds, ref), AuthorizationAccessError);
  assert.equal((await listAIEstimateChangeOrders(db, authority, permissionIds, ref)).orders[0].id, orderId);
  assert.doesNotMatch(JSON.stringify(await readAIChangeOrder(db, authority, permissionIds, { ...ref, orderId })), /Private staff notes/);
  const archive = { ...scope, mode: "archive", expectedVersion: 2, submissionId: randomUUID() };
  await assert.rejects(setEstimateArchived(db, actor, permissionIds, archive), /resolve the open change order/i);
  const savedOrder = await db("estimate_change_orders").where({ workspaceId, id: orderId }).first();
  await assert.rejects(db("estimate_change_orders").insert({ ...savedOrder, id: randomUUID(), sequence: 2,
    draft: JSON.stringify(savedOrder.draft) }), { code: "23505", constraint: "change_order_one_open" });
  const originalCreateRequest = requests[createdIndex];
  const read = () => readEstimateChangeOrderReview(db, actor, permissionIds, estimateId, orderId);
  const incomplete = await read();
  assert.equal(incomplete.state, "draft");
  if (incomplete.state !== "draft") throw new Error("Expected an incomplete draft");
  assert.equal(incomplete.document, null);

  const update = { ...scope, orderId, expectedVersion: 1, submissionId: randomUUID(),
    draft: { ...draft, title: "Reduced repair", reason: "Site conditions", scope: "Remove repair hours",
      validUntil: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), lines: [line] } };
  await assert.rejects(updateEstimateChangeOrderDraft(db, actor, permissionIds.filter(id => id !== "estimates.update"), update),
    AuthorizationAccessError);
  const { internalNotes, ...fields } = update.draft;
  const aiUpdate = { ...ref, orderId, submissionId: update.submissionId, expectedVersion: update.expectedVersion, fields };
  assert.throws(() => updateAIChangeOrderDraft(db, authority, permissionIds, {
    ...aiUpdate, fields: { internalNotes: "Unapproved connector edit" },
  }), { name: "ZodError" });
  await assert.rejects(updateAIChangeOrderDraft(db, authority, permissionIds.filter(id => id !== "estimates.update"), aiUpdate),
    AuthorizationAccessError);
  const aiSaved = await updateAIChangeOrderDraft(db, authority, permissionIds, aiUpdate);
  assert.equal(aiSaved.version, 2);
  assert.deepEqual(await updateAIChangeOrderDraft(db, authority, permissionIds, aiUpdate), aiSaved);
  await assert.rejects(updateAIChangeOrderDraft(db, authority, permissionIds, { ...aiUpdate, submissionId: randomUUID() }),
    EstimateChangeOrderConflictError);
  const blockedReview = await read();
  assert.equal(blockedReview.state, "draft");
  if (blockedReview.state !== "draft") throw new Error("Expected a pricing-blocked draft");
  assert.equal(blockedReview.pricing.state, "blocked");
  assert.equal(blockedReview.draft.internalNotes, internalNotes);
  assert.match(blockedReview.sharingIssue ?? "", /fixed discount exceeds/i);
  const publish = { ...scope, orderId, submissionId: randomUUID(), mode: "publish", expectedVersion: 2, reviewHash: "0".repeat(64) };
  await assert.rejects(shareEstimateChangeOrder(db, actor, permissionIds, publish), /fixed discount exceeds/i);

  const validDraft = { ...update.draft, lines: [{ ...line, affectedQuantity: "4" }] };
  await updateEstimateChangeOrderDraft(db, actor, permissionIds,
    { ...update, draft: validDraft, submissionId: randomUUID(), expectedVersion: 2 });
  assert.deepEqual(await createEstimateChangeOrderDraft(db, actor, permissionIds, originalCreateRequest), createdOrder);
  const review = await read();
  if (review.state !== "draft" || review.pricing.state !== "ready") throw new Error("Expected a priced draft");
  assert.equal(review.canShare, true);
  assert.ok(review.document);
  assert.ok(review.reviewHash);
  assert.equal(review.document.after.totalCents, 20000);
  const draftList = await readEstimateChangeOrderList(db, actor, permissionIds, estimateId);
  assert.equal(draftList.canCreate, false);
  assert.equal(draftList.agreedTotalCents, 40000);
  assert.deepEqual(draftList.orders[0], { id: orderId, number: createdOrder.number, version: review.version,
    status: "draft", title: "Reduced repair", deltaCents: -20000, proposedTotalCents: 20000, decisionDate: null });
  assert.deepEqual(review.pricing.depositReview, { quotedDepositCents: 30000, differenceCents: 10000 });
  const handoff = await reviewAIChangeOrderAction(db, authority, permissionIds, { ...ref, orderId, action: "publish" });
  assert.equal(handoff.available, true);
  assert.match(handoff.path, /review=1$/);
  assert.equal(await db("estimate_change_order_deliveries").where({ workspaceId, orderId }).first(), undefined);
  const share = { ...publish, expectedVersion: review.version, reviewHash: review.reviewHash,
    mode: "send", recipientEmail: "delivery@example.test", subject: "Reviewed change order" };
  await assert.rejects(shareEstimateChangeOrder(db, actor, permissionIds.filter(id => id !== "estimates.send"), share),
    AuthorizationAccessError);
  await assert.rejects(shareEstimateChangeOrder(db, actor, permissionIds, { ...share, expectedVersion: 2 }),
    EstimateChangeOrderConflictError);
  await assert.rejects(shareEstimateChangeOrder(db, actor, permissionIds, { ...share, reviewHash: "0".repeat(64) }),
    EstimateChangeOrderConflictError);
  const receipts = await Promise.all([
    shareEstimateChangeOrder(db, actor, permissionIds, share), shareEstimateChangeOrder(db, actor, permissionIds, share),
  ]);
  assert.deepEqual(receipts[0], receipts[1]);
  assert.equal(receipts[0].status, "sent");
  const deliveries = await db("estimate_change_order_deliveries").where({ workspaceId, orderId });
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].recipient, share.recipientEmail);
  assert.equal(deliveries[0].status, "queued");
  const { token } = await readEstimateChangeOrderCustomerLink(db, actor, permissionIds, estimateId, orderId);
  const publicRead = await readPublicEstimateChangeOrder(db, token, "fixture");
  assert.deepEqual(publicRead, { state: "ready", document: review.document });
  assert.doesNotMatch(JSON.stringify(publicRead), /Private staff notes|delivery@example.test|customer@example.test|example.test\/payment/);
  assert.deepEqual(await readPublicEstimateChangeOrder(db, "invalid", "fixture"), { state: "not-found" });

  await db("estimate_change_order_links").where({ workspaceId, orderId }).update({ expiresAt: new Date(0) });
  assert.deepEqual(await readPublicEstimateChangeOrder(db, token, "fixture"), { state: "expired" });
  const nextDraft = { ...validDraft, validUntil: "", lines: [{ ...line, id: randomUUID(), affectedQuantity: "4" }] };
  await assert.rejects(createEstimateChangeOrderDraft(db, actor, permissionIds,
    { ...create, submissionId: randomUUID(), draft: { ...nextDraft, lines: validDraft.lines } }), EstimateChangeOrderConflictError);
  const draftFields = { ...fields, validUntil: nextDraft.validUntil, lines: nextDraft.lines };
  const aiCreate = { ...ref, submissionId: randomUUID(), draft: draftFields };
  const [next, concurrent] = await Promise.all([
    createAIChangeOrderDraft(db, authority, permissionIds, aiCreate),
    createAIChangeOrderDraft(db, authority, permissionIds, aiCreate),
  ]);
  assert.equal(next.state, "saved");
  if (next.state !== "saved") throw new Error("Expected an AI-created draft.");
  assert.deepEqual(concurrent, next);
  const alreadyOpen = await createAIChangeOrderDraft(db, authority, permissionIds, { ...aiCreate, submissionId: randomUUID() });
  assert.equal(alreadyOpen.state, "already-open");
  if (alreadyOpen.state === "already-open") assert.equal(alreadyOpen.id, next.orderId);
  assert.equal(next.number, "CO-02");
  const expiredDelivery = await db("estimate_change_order_deliveries").where({ workspaceId, orderId }).first("status");
  assert.equal(expiredDelivery?.status, "cancelled");
  const nextReview = await readEstimateChangeOrderReview(db, actor, permissionIds, estimateId, next.orderId);
  if (nextReview.state !== "draft" || !nextReview.reviewHash) throw new Error("Expected a publishable draft");
  await shareEstimateChangeOrder(db, actor, permissionIds, { ...publish, orderId: next.orderId, submissionId: randomUUID(),
    expectedVersion: next.version, reviewHash: nextReview.reviewHash });
  assert.equal(await db("estimate_change_order_deliveries").where({ workspaceId, orderId: next.orderId }).first(), undefined);
  const nextLink = await db("estimate_change_order_links").where({ workspaceId, orderId: next.orderId }).first("expiresAt");
  assert.equal(nextLink?.expiresAt, null);

  const reviewDecision = (id: string) => readEstimateChangeOrderDecisionReview(db, actor, permissionIds, estimateId, id);
  const decide = (command: unknown) => recordEstimateChangeOrderDecision(db, actor, permissionIds, command);
  const decisionBinding = async (id: string) => {
    const review = await reviewDecision(id);
    return { ...scope, orderId: id, submissionId: randomUUID(), expectedVersion: review.order.version,
      snapshotHash: review.snapshotHash, decisionDate: review.today, channel: "email", note: "Staff-only decision note" };
  };
  const toDecision = async (id: string, outcome: "accepted" | "declined") => ({ ...await decisionBinding(id), mode: "record", outcome });
  const expireDecision = await toDecision(orderId, "accepted");
  assert.equal((await reviewDecision(orderId)).canDecide, false);
  await assert.rejects(decide(expireDecision), /awaiting a response/i);
  const acceptance = await toDecision(next.orderId, "accepted");
  const originalCorrection = { ...scope, submissionId: randomUUID(), mode: "correct", expectedVersion: 2,
    expectedDecisionId: originalDecisions[0].id, snapshotHash: originalHash, reason: "Source outcome correction",
    outcome: "declined", decisionDate: acceptance.decisionDate, channel: "email", note: "" };
  await assert.rejects(recordEstimateDecision(db, actor, permissionIds, originalCorrection), /resolve the open change order/i);
  await assert.rejects(recordEstimateChangeOrderDecision(db, actor, permissionIds.filter(id => id !== "estimates.decide"), acceptance),
    AuthorizationAccessError);
  const readOnly = await readEstimateChangeOrderDecisionReview(db, actor,
    permissionIds.filter(id => id !== "estimates.decide"), estimateId, next.orderId);
  assert.equal(readOnly.canDecide, false);
  assert.equal(readOnly.order.proposedTotalCents, 20000);
  await assert.rejects(decide({ ...acceptance, decisionDate: "9999-12-31" }), /later than today/i);
  await assert.rejects(decide({ ...acceptance, snapshotHash: "0".repeat(64) }), EstimateChangeOrderConflictError);
  const [accepted, duplicate] = await Promise.all([decide(acceptance), decide(acceptance)]);
  assert.deepEqual(duplicate, accepted);
  await assert.rejects(decide({ ...acceptance, outcome: "declined", submissionId: randomUUID() }), EstimateChangeOrderConflictError);
  await assert.rejects(recordEstimateDecision(db, actor, permissionIds, originalCorrection), /accepted change order/i);
  const acceptedReview = await reviewDecision(next.orderId);
  assert.equal(acceptedReview.needsBillingReview, true);
  assert.deepEqual(acceptedReview.agreement, { originalTotalCents: 40000, acceptedDeltaCents: -20000, agreedTotalCents: 20000, version: 1 });
  assert.equal(acceptedReview.canCorrectDecision, true);
  assert.equal(acceptedReview.canDecide, false);
  const publicAccepted = await readEstimateChangeOrderCustomerLink(db, actor, permissionIds, estimateId, next.orderId);
  assert.deepEqual(await readPublicEstimateChangeOrder(db, publicAccepted.token, "decision-fixture"),
    { state: "ready", document: nextReview.document });

  async function shareNextOrder(change: string | Extract<EstimateChangeOrderLine, { kind: "add" }>) {
    const { agreement } = await readEstimateChangeOrderContext(db, actor, permissionIds, estimateId);
    const operation = typeof change === "string"
      ? { ...line, id: randomUUID(), sourceItemId: agreement.items[0].id, affectedQuantity: change }
      : change;
    const created = await createEstimateChangeOrderDraft(db, actor, permissionIds, { ...scope, submissionId: randomUUID(),
      draft: { ...nextDraft, basis: agreement.basis, lines: [operation] } });
    const review = await readEstimateChangeOrderReview(db, actor, permissionIds, estimateId, created.orderId);
    if (review.state !== "draft" || !review.reviewHash) throw new Error("Expected a shareable change order against the current agreement.");
    await shareEstimateChangeOrder(db, actor, permissionIds, { ...share, orderId: created.orderId, submissionId: randomUUID(),
      expectedVersion: created.version, reviewHash: review.reviewHash });
    return created.orderId;
  }
  assert.equal(await db("invoices").where({ workspaceId }).first(), undefined);
  const conversion = await readInvoiceConversionReview(db, actor, permissionIds, scope);
  assert.equal(conversion.totalCents, 40000);
  assert.equal(conversion.changeOrders?.agreedTotalCents, 20000);
  const convert = { ...scope, submissionId: randomUUID(), snapshotHash: conversion.snapshotHash, expectedVersion: conversion.expectedVersion,
    customerId, expectedCustomerVersion: conversion.expectedCustomerVersion, parentType: conversion.parentType,
    parentId: conversion.parentId, expectedParentVersion: conversion.expectedParentVersion };
  const converted = await convertEstimateToInvoiceDraft(db, actor, permissionIds, convert);
  if (converted.state !== "created") throw new Error("Expected an invoice converted from the accepted agreement.");
  assert.deepEqual(await convertEstimateToInvoiceDraft(db, actor, permissionIds, { ...convert, submissionId: randomUUID() }), { state: "duplicate" });
  const invoiceScope = { workspaceId, invoiceId: converted.invoiceId };
  const aiBilling = await readAIInvoiceChangeOrders(db, authority, permissionIds, {
    invoice: { kind: "draft", invoiceId: invoiceScope.invoiceId },
  });
  assert.equal(aiBilling.state, "draft");
  if (aiBilling.state !== "draft") throw new Error("Expected AI draft invoice coverage.");
  assert.equal(aiBilling.agreedTotalCents, 20000);
  const readBilling = () => readInvoiceChangeOrderBillingReview(db, actor, permissionIds, invoiceScope);
  const draftBilling = async () => {
    const view = await readBilling();
    if (view?.kind !== "draft") throw new Error("Expected draft billing review.");
    return view;
  };
  const issueRequest = async () => {
    const review = await readInvoiceIssuanceReview(db, actor, permissionIds, invoiceScope);
    assert.ok(review.reviewHash);
    return { ...invoiceScope, submissionId: randomUUID(), expectedVersion: review.version, reviewHash: review.reviewHash };
  };
  const draftInvoice = await readInvoiceDraft(db, actor, permissionIds, invoiceScope);
  assert.equal(draftInvoice.values.items[0].quantity, "6");
  const savedDraft = await updateInvoiceDraft(db, actor, permissionIds, { ...invoiceScope, expectedVersion: draftInvoice.version,
    values: { ...draftInvoice.values, terms: { ...draftInvoice.values.terms, dueDate: "9999-12-31" } } });
  const firstBilling = await draftBilling();
  assert.equal(firstBilling.invoiceTotalCents, 20000);
  assert.equal(firstBilling.pricingStatus, "current");
  const firstConfirmationInput = { ...invoiceScope, submissionId: randomUUID(), draftVersion: firstBilling.draftVersion,
    acceptedSetVersion: firstBilling.acceptedSetVersion, selections: { [next.orderId]: "included" } };
  const confirmCoverage = (command: unknown) => confirmInvoiceChangeOrderCoverage(db, actor, permissionIds, command);
  await assert.rejects(issueInvoice(db, actor, permissionIds, await issueRequest()), InvoiceChangeOrderCoverageError);
  await assert.rejects(confirmCoverage({ ...firstConfirmationInput, selections: { [randomUUID()]: "included" } }), /every accepted change order/);
  await assert.rejects(confirmInvoiceChangeOrderCoverage(db, actor, permissionIds.filter(id => id !== "invoices.issue"), firstConfirmationInput),
    AuthorizationAccessError);
  await assert.rejects(confirmInvoiceChangeOrderCoverage(db, actor, permissionIds.filter(id => id !== "estimates.read"), firstConfirmationInput),
    AuthorizationAccessError);
  const firstConfirmation = await confirmCoverage(firstConfirmationInput);
  assert.deepEqual(await confirmCoverage(firstConfirmationInput), firstConfirmation);
  await updateInvoiceDraft(db, actor, permissionIds, { ...invoiceScope, expectedVersion: savedDraft.version,
    values: { ...draftInvoice.values, terms: { ...draftInvoice.values.terms, dueDate: "9999-12-31" }, scope: "Reviewed scope" } });
  const edited = await draftBilling();
  assert.equal(edited.confirmation, undefined);
  await assert.rejects(issueInvoice(db, actor, permissionIds,
    { ...await issueRequest(), coverageConfirmationId: firstConfirmation.id }), InvoiceChangeOrderCoverageError);
  const refreshed = await confirmCoverage({ ...firstConfirmationInput, submissionId: randomUUID(), draftVersion: edited.draftVersion });
  const declineId = await shareNextOrder("1");
  const decline = await decide(await toDecision(declineId, "declined"));
  assert.equal(decline.decision.outcome, "declined");
  const declinedReview = await reviewDecision(declineId);
  assert.equal(declinedReview.needsBillingReview, false);
  assert.equal(declinedReview.depositReview, null);
  assert.deepEqual(declinedReview.agreement, acceptedReview.agreement);
  const declinedDelivery = await db("estimate_change_order_deliveries").where({ workspaceId, orderId: declineId }).first("status");
  assert.equal(declinedDelivery?.status, "cancelled");

  const laterId = await shareNextOrder("2");
  const laterAcceptance = await toDecision(laterId, "accepted");
  const existingVersion = laterAcceptance.expectedVersion;
  const nextVersion = existingVersion + 1;
  const blockingActivity = randomUUID();
  await db("estimate_change_order_activity").insert({ workspaceId, id: blockingActivity, orderId: laterId,
    orderVersion: nextVersion, type: "decision-recorded", actorId: userId });
  await assert.rejects(decide(laterAcceptance), { code: "23505", constraint: "change_order_activity_version" });
  const afterFailedDecision = await reviewDecision(laterId);
  assert.equal(afterFailedDecision.order.version, existingVersion);
  assert.equal(afterFailedDecision.decision, null);
  assert.deepEqual(afterFailedDecision.agreement, acceptedReview.agreement);
  const queuedAfterFailure = await db("estimate_change_order_deliveries").where({ workspaceId, orderId: laterId }).first("status");
  assert.equal(queuedAfterFailure?.status, "queued");
  await db("estimate_change_order_activity").where({ workspaceId, id: blockingActivity }).delete();
  await decide(laterAcceptance);
  const updatedAgreement = (await readEstimateChangeOrderContext(db, actor, permissionIds, estimateId)).agreement;
  assert.equal(updatedAgreement.agreedTotalCents, 10000);
  assert.equal(updatedAgreement.items[0].quantity, "4");
  assert.equal(updatedAgreement.basis.agreementVersion, 2);
  const withLaterOrder = await draftBilling();
  assert.equal(withLaterOrder.pricingStatus, "prior-agreement");
  assert.equal(withLaterOrder.agreedPricing.items[0].quantity, "4");
  assert.equal(withLaterOrder.confirmation, undefined);
  assert.notEqual(withLaterOrder.acceptedSetVersion, refreshed.acceptedSetVersion);
  await assert.rejects(issueInvoice(db, actor, permissionIds,
    { ...await issueRequest(), coverageConfirmationId: refreshed.id }), InvoiceChangeOrderCoverageError);
  const finalCoverage = { ...firstConfirmationInput, submissionId: randomUUID(),
    acceptedSetVersion: withLaterOrder.acceptedSetVersion, draftVersion: withLaterOrder.draftVersion,
    selections: { [next.orderId]: "included", [laterId]: "separate" } };
  const previousCoverage = await confirmCoverage({ ...finalCoverage, submissionId: randomUUID(),
    selections: { [next.orderId]: "separate", [laterId]: "included" } });
  const readyCoverage = await confirmCoverage(finalCoverage);
  await assert.rejects(issueInvoice(db, actor, permissionIds,
    { ...await issueRequest(), coverageConfirmationId: previousCoverage.id }), InvoiceChangeOrderCoverageError);

  const correction = { ...await decisionBinding(next.orderId), mode: "correct", expectedVersion: accepted.version,
    previousDecisionId: accepted.decision.id, channel: "phone", reason: "Verified the customer called", note: "Adjusted staff notes" };
  await assert.rejects(decide({ ...correction, previousDecisionId: randomUUID() }), EstimateChangeOrderConflictError);
  const corrected = await decide(correction);
  assert.equal(corrected.decision.outcome, "accepted");
  assert.equal(corrected.decision.channel, "phone");
  assert.deepEqual(await decide(correction), corrected);
  assert.deepEqual(await decide(acceptance), accepted);
  await assert.rejects(decide({ ...correction, submissionId: randomUUID() }), EstimateChangeOrderConflictError);
  assert.deepEqual((await readEstimateChangeOrderContext(db, actor, permissionIds, estimateId)).agreement, updatedAgreement);
  const history = await readEstimateChangeOrderDecisionHistory(db, actor, permissionIds, estimateId, next.orderId);
  assert.deepEqual(history.events.map(event => event.kind), ["corrected", "recorded", "shared"]);
  const [correctionEvent, initialEvent] = history.events;
  if (correctionEvent.kind !== "corrected" || initialEvent.kind !== "recorded") throw new Error("Expected immutable decision history");
  assert.equal(correctionEvent.reason, correction.reason);
  assert.deepEqual(initialEvent.decision, accepted.decision);
  assert.deepEqual(await readPublicEstimateChangeOrder(db, publicAccepted.token, "decision-fixture"),
    { state: "ready", document: nextReview.document });

  assert.deepEqual((await draftBilling()).confirmation, readyCoverage);
  const issue = { ...await issueRequest(), coverageConfirmationId: readyCoverage.id };
  await db.raw("ALTER TABLE invoice_issued_change_order_coverage ADD CONSTRAINT rehearsal_block_issue CHECK (false)");
  try {
    await assert.rejects(issueInvoice(db, actor, permissionIds, issue), { code: "23514", constraint: "rehearsal_block_issue" });
    assert.equal(await db("invoiceIssuances").where(invoiceScope).first(), undefined);
    assert.equal(await db("workspaceInvoiceCounters").where({ workspaceId }).first(), undefined);
  } finally {
    await db.raw("ALTER TABLE invoice_issued_change_order_coverage DROP CONSTRAINT rehearsal_block_issue");
  }
  const [issued, retriedIssue] = await Promise.all([issueInvoice(db, actor, permissionIds, issue), issueInvoice(db, actor, permissionIds, issue)]);
  assert.deepEqual(issued, retriedIssue);
  const frozenInvoice = await db("invoiceIssuances").where(invoiceScope).first();
  const frozenCoverage = await db("invoice_issued_change_order_coverage").where(invoiceScope).first();
  assert.equal(frozenCoverage.coverageId, readyCoverage.id);
  const afterIssueId = await shareNextOrder({ kind: "add", id: randomUUID(), item: { ...content.items[0], quantity: "1", unitPrice: "25" } });
  const hasWorker = await db("pg_roles").where({ rolname: "salesmora_worker" }).first("rolname");
  const processMail: typeof processEstimateChangeOrderEmails = (connection, send, limit) => connection.transaction(async trx => {
    if (hasWorker) await trx.raw('SET LOCAL ROLE "salesmora_worker"');
    return processEstimateChangeOrderEmails(trx, send, limit);
  });
  const retry = await processMail(db, async () => { throw new Error("Fixture transport failed"); });
  assert.deepEqual(retry, { failed: 0, sent: 0, retryPending: 1 });
  await db("estimate_change_order_deliveries").where({ workspaceId, orderId: afterIssueId }).update({ nextAttemptAt: new Date(0) });
  const rendered: string[] = [];
  const deliver = () => processMail(db, async mail => {
    assert.equal(mail.orderId, afterIssueId);
    assert.equal(mail.recipient, share.recipientEmail);
    assert.equal(mail.replyTo, content.business.email);
    rendered.push(mail.token);
    return { providerMessageId: "fixture-message" };
  });
  const batches = await Promise.all([deliver(), deliver()]);
  assert.equal(batches.reduce((count, batch) => count + batch.sent, 0), 1);
  assert.equal(rendered.length, 1);
  assert.equal((await readPublicEstimateChangeOrder(db, rendered[0], "fixture-email")).state, "ready");
  const mailRow = await db("estimate_change_order_deliveries").where({ workspaceId, orderId: afterIssueId }).first();
  assert.equal(mailRow?.status, "sent");
  assert.equal(mailRow?.attemptCount, 2);
  await decide(await toDecision(afterIssueId, "accepted"));
  const issuedBilling = await readBilling();
  if (issuedBilling?.kind !== "issued") throw new Error("Expected issued billing review.");
  assert.equal(issuedBilling.invoiceTotalCents, 20000);
  assert.equal(issuedBilling.agreedTotalCents, 12500);
  assert.deepEqual(issuedBilling.orders.map(order => order.disposition), ["included", "separate", "after-issue"]);
  const aiIssuedBilling = await readAIInvoiceChangeOrders(db, authority, permissionIds, {
    invoice: { kind: "issued", invoiceNumber: issued.number },
  });
  assert.equal(aiIssuedBilling.state, "issued");
  if (aiIssuedBilling.state !== "issued") throw new Error("Expected AI issued invoice coverage.");
  assert.deepEqual(aiIssuedBilling.orders.map(order => order.disposition), ["included", "separate", "after-issue"]);
  assert.equal(issuedBilling.recordedPaymentCents, undefined);
  const payment = await readInvoicePayment(db, actor, permissionIds, invoiceScope);
  await mutateInvoicePayment(db, actor, permissionIds, { ...invoiceScope, expectedSnapshotHash: issued.snapshotHash,
    action: "record", paymentDate: payment.defaultPaymentDate });
  const paymentEvents = await db("invoicePaymentEvents").where(invoiceScope);
  const afterPaymentId = await shareNextOrder("1");
  await decide(await toDecision(afterPaymentId, "accepted"));
  const paidBilling = await readBilling();
  if (paidBilling?.kind !== "issued") throw new Error("Expected paid billing review.");
  assert.equal(paidBilling.invoiceTotalCents, 20000);
  assert.equal(paidBilling.recordedPaymentCents, 20000);
  assert.equal(paidBilling.agreedTotalCents, 7500);
  const orderList = await readEstimateChangeOrderList(db, actor, permissionIds, estimateId);
  assert.equal(orderList.agreedTotalCents, 7500);
  assert.equal(orderList.acceptedDeltaCents, -32500);
  assert.equal(orderList.canCreate, true);
  assert.equal(orderList.orders.filter(order => order.status === "accepted").length, 4);
  assert.equal(orderList.orders.find(order => order.id === declineId)?.decisionDate, acceptance.decisionDate);
  assert.deepEqual(paidBilling.orders.map(order => order.disposition), ["included", "separate", "after-issue", "after-issue"]);
  assert.deepEqual(await db("invoiceIssuances").where(invoiceScope).first(), frozenInvoice);
  assert.deepEqual(await db("invoice_issued_change_order_coverage").where(invoiceScope).first(), frozenCoverage);
  assert.deepEqual(await db("invoicePaymentEvents").where(invoiceScope), paymentEvents);

  assert.deepEqual(await db("estimates").where({ workspaceId, id: estimateId }).first(), originalEstimate);
  assert.deepEqual(await db("estimate_decisions").where(scope), originalDecisions);
  const preserved = await db("estimate_snapshots").where({ ...scope, id: snapshotId }).first("contentHash");
  assert.equal(preserved?.contentHash, originalHash);
  assert.equal((await db("invoices").where({ workspaceId })).length, 1);
  assert.equal((await setEstimateArchived(db, actor, permissionIds, archive)).archived, true);
}

try {
  await owner.raw("CREATE DATABASE ??", [database]);
  created = true;
  const priorMigrations = new URL("../baseline-migrations/", import.meta.url);
  const migrationSource: Knex.MigrationSource<string> = {
    getMigrations: async () => readdirSync(priorMigrations).filter(name => /^\d+_.+\.ts$/.test(name) &&
      name < changeOrderMigration).sort(),
    getMigrationName: name => name,
    getMigration: name => import(new URL(name, priorMigrations).href),
  };
  await db.migrate.latest({ schemaName: "public", migrationSource });
  await exerciseChangeOrders();
  console.log("Estimate change order persistence, sharing, decisions, and invoice coverage rehearsal passed.");
} finally {
  await db.destroy();
  try {
    if (created) await owner.raw("DROP DATABASE ??", [database]);
  } finally {
    await owner.destroy();
  }
}
