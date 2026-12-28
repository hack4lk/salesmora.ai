import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { permissionIds, type EstimateSnapshotPaperContent } from "@salesmora/contracts";
import { createDefaultWorkspacePolicy, estimateSharingAmounts } from "@salesmora/domain";
import { AuthorizationAccessError, loadWorkspaceAuthorization, withWorkspaceAuthoritySnapshot } from "../authorization/store";
import { processAccountDeletions, requestAccountDeletion } from "../account-deletion";
import { estimateSnapshotHash } from "../estimates/sharing-paper";
import { applyRuntimeGrants } from "../runtime-roles";
import { convertEstimateToInvoiceDraft, readInvoiceConversionReview, resolveInvoiceConversion } from "./conversion";
import { createInvoiceDraft, InvoiceDraftConflictError, InvoiceDraftContextError,
  InvoiceDraftValidationError, readInvoiceDraft, resolveInvoiceDraftCreation, updateInvoiceDraft } from "./drafts";
import { issueInvoice, readInvoiceIssuanceReview } from "./issuance";
import { operateInvoiceChatConversion, proposeInvoiceChatConversion, readInvoiceChatConversion } from "./chat-conversion";
import { invoiceConversionChatBindingSchema } from "@salesmora/contracts";
import { invoiceDraftChatBindingSchema, type InvoiceDraftChatInput } from "@salesmora/contracts";
import { operateInvoiceChatDraft, proposeInvoiceChatDraft, readInvoiceChatDraft } from "./chat-draft";

export async function checkInvoiceConversionService(db: Knex) {
  const workspaceId = randomUUID(), ownerId = randomUUID(), officeId = randomUUID();
  for (const id of [ownerId, officeId]) await db("users").insert({
    id, name: "Conversion fixture", email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date(),
    termsVersion: "test", termsAcceptedAt: new Date(),
  });
  const policy = createDefaultWorkspacePolicy(workspaceId);
  for (const permission of ["invoices.read", "invoices.create", "invoices.update"] as const) {
    policy.grants.push({ role: "office", permission, scope: "workspace" });
  }
  await db.transaction(async trx => {
    await trx("workspaces").insert({ id: workspaceId, ownerId, businessName: "Conversion fixture",
      businessType: "test", postalCode: "", serviceRange: "" });
    await trx("workspaceMemberships").insert([
      { workspaceId, userId: ownerId, role: "owner" }, { workspaceId, userId: officeId, role: "office" },
    ]);
    await trx("workspacePolicies").insert({ workspaceId });
    await trx("workspaceRolePolicies").insert(policy.grants.map(grant => ({ workspaceId, ...grant })));
  });
  const customerId = randomUUID(), otherCustomerId = randomUUID(), leadId = randomUUID(), jobId = randomUUID();
  for (const id of [customerId, otherCustomerId]) await db("customers").insert({
    id, workspaceId, name: id === customerId ? "Reviewed customer" : "Other customer", type: "person",
    companyName: "", email: "", phone: "", location: "", internalNotes: "",
  });
  await db("leads").insert({ id: leadId, workspaceId, customerId, createdBy: ownerId,
    submissionId: randomUUID(), submissionHash: "fixture", name: "Lead", email: "", phone: "", service: "",
    address: "", details: "", notes: "", source: "other", stage: "new" });
  await db("jobs").insert({ id: jobId, workspaceId, customerId, customerName: "Reviewed customer",
    title: "Job", service: "", location: "", description: "" });
  const owner = { workspaceId, userId: ownerId }, office = { workspaceId, userId: officeId };

  const changes: InvoiceDraftChatInput["changes"] = {
    name: null, scope: null, message: null, paymentTerms: null, termsNote: null, discount: null, taxRate: null,
    items: null, issueDate: null, dueDate: null, recipientName: null, recipientEmail: null, serviceAddress: null,
    internalNotes: null, paymentLink: null,
  };
  const draftThread = randomUUID();
  await db("chatThreads").insert({ id: draftThread, ...owner });
  async function draftProposal(request: InvoiceDraftChatInput, message: string) {
    const turnId = randomUUID();
    await db("chatTurns").insert({ id: turnId, threadId: draftThread, ...owner, clientTurnId: randomUUID(),
      requestHash: "fixture", surfaceKey: "home", state: "running", pageContext: JSON.stringify({}),
      leaseUntil: new Date(Date.now() + 60000), proposalFamilies: JSON.stringify([]) });
    await db("chatMessages").insert({ id: randomUUID(), turnId, role: "user", text: message });
    try {
      const ticket = await proposeInvoiceChatDraft(db, owner, permissionIds, turnId,
        { request }, new AbortController().signal);
      return invoiceDraftChatBindingSchema.parse({ id: ticket.id, actionType: ticket.actionType,
        inputHash: ticket.inputHash, authorizationVersion: ticket.authorizationVersion });
    } finally { await db("chatTurns").where({ id: turnId }).update({ state: "completed" }); }
  }
  const createRequest: InvoiceDraftChatInput = { operation: "create", parentType: "customer", parentRef: customerId,
    invoiceRef: null, changes: { ...changes, name: "Roof invoice" } };
  const createMessage = `Create Roof invoice for ${customerId}`;
  await assert.rejects(draftProposal(createRequest, "Create an invoice"), /exact customer/);
  const cancelDraft = await draftProposal(createRequest, createMessage);
  await operateInvoiceChatDraft(db, owner, permissionIds, { workspaceId, request: cancelDraft, decision: "cancel" });
  await assert.rejects(operateInvoiceChatDraft(db, owner, permissionIds,
    { workspaceId, request: cancelDraft, decision: "confirm" }), InvoiceDraftConflictError);
  const createDraft = await draftProposal(createRequest, createMessage);
  const draftDecision = { workspaceId, request: createDraft, decision: "confirm" };
  await assert.rejects(operateInvoiceChatDraft(db, office, permissionIds, draftDecision), AuthorizationAccessError);
  await assert.rejects(operateInvoiceChatDraft(db, owner, permissionIds.filter(id => id !== "invoices.create"), draftDecision),
    AuthorizationAccessError);
  await assert.rejects(readInvoiceChatDraft(db, owner, permissionIds, { ...createDraft, inputHash: "0".repeat(64) }),
    InvoiceDraftConflictError);
  const beforeDraft = await db("invoices").where({ workspaceId }).count<{ count: string }[]>("id as count");
  assert.equal(Number(beforeDraft[0].count), 0);
  const [created, createdAgain] = await Promise.all([
    operateInvoiceChatDraft(db, owner, permissionIds, draftDecision),
    operateInvoiceChatDraft(db, owner, permissionIds, draftDecision),
  ]);
  assert.deepEqual(created, createdAgain);
  assert.equal(created.view.receipt?.version, 1);
  const createdId = created.view.receipt!.id;
  const updateRequest: InvoiceDraftChatInput = { operation: "update", parentType: null, parentRef: null,
    invoiceRef: createdId, changes: { ...changes, scope: "Repair roof" } };
  await assert.rejects(draftProposal(updateRequest, `Update ${createdId}`), /Quote each changed value/);
  const updateDraft = await draftProposal(updateRequest, `For ${createdId}, set scope to Repair roof`);
  const updateDecision = { workspaceId, request: updateDraft, decision: "confirm" };
  await assert.rejects(operateInvoiceChatDraft(db, owner, permissionIds.filter(id => id !== "invoices.update"), updateDecision),
    AuthorizationAccessError);
  await db("customers").where({ workspaceId, id: customerId }).increment("version", 1);
  await assert.rejects(operateInvoiceChatDraft(db, owner, permissionIds, updateDecision), InvoiceDraftConflictError);
  await db("customers").where({ workspaceId, id: customerId }).decrement("version", 1);
  const [updated, updatedAgain] = await Promise.all([
    operateInvoiceChatDraft(db, owner, permissionIds, updateDecision),
    operateInvoiceChatDraft(db, owner, permissionIds, updateDecision),
  ]);
  assert.deepEqual(updated, updatedAgain);
  assert.equal(updated.view.receipt?.version, 2);
  assert.equal((await readInvoiceDraft(db, owner, permissionIds, { workspaceId, invoiceId: createdId })).values.scope, "Repair roof");
  const materialId = randomUUID();
  await db("materialCatalog").insert({ id: materialId, workspaceId, name: "Roof tile", unit: "each", sku: "TILE", priceCents: 1200 });
  const catalogRequest: InvoiceDraftChatInput = { ...updateRequest, changes: { ...changes, items: [{
    savedLineId: null, description: "Roof tile", quantity: "1", unit: "each", taxable: false, included: false,
    unitPrice: null, priceSource: "catalog", priceQuote: null, catalogRef: "TILE",
  }] } };
  const catalogMessage = `For ${createdId}, add 1 Roof tile from TILE`;
  const staleCatalog = await draftProposal(catalogRequest, catalogMessage);
  await db("materialCatalog").where({ workspaceId, id: materialId }).update({ priceCents: 1300 });
  await assert.rejects(operateInvoiceChatDraft(db, owner, permissionIds,
    { workspaceId, request: staleCatalog, decision: "confirm" }), InvoiceDraftConflictError);
  const catalogDraft = await draftProposal(catalogRequest, catalogMessage);
  const catalogResult = await operateInvoiceChatDraft(db, owner, permissionIds,
    { workspaceId, request: catalogDraft, decision: "confirm" });
  assert.equal(catalogResult.view.receipt?.version, 3);
  assert.equal((await readInvoiceDraft(db, owner, permissionIds, { workspaceId, invoiceId: createdId })).values.items[0].unitPrice, "13.00");
  await db("invoices").where({ workspaceId, id: createdId }).delete();

  async function estimate(parentType: "lead" | "job" | "customer" = "lead", source?: { id: string; number: number }) {
    const id = randomUUID(), snapshotId = randomUUID();
    const parent = parentType === "lead" ? { leadId, customerId: null } :
      parentType === "job" ? { jobId, customerId } : { customerId };
    const [row] = await db("estimates").insert({
      id, workspaceId, name: "Accepted work", status: "accepted", version: 2, acceptedTotalCents: 10000,
      parentType, ...parent, ...(source ? { estimateNumber: source.number, sourceEstimateId: source.id } : {}),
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
    const amounts = estimateSharingAmounts(content);
    assert.ok(amounts);
    const snapshot = { formatVersion: 1 as const, content, amounts };
    const hash = estimateSnapshotHash(snapshot);
    await db("estimate_snapshots").insert({ id: snapshotId, workspaceId, estimateId: id,
      content: JSON.stringify(snapshot), contentHash: hash });
    await db("estimate_decisions").insert({ id: randomUUID(), workspaceId, estimateId: id, snapshotId,
      estimateVersion: 2, outcome: "accepted", decisionDate: "2026-01-02", channel: "email",
      note: "", snapshotTotalCents: 10000, actorId: ownerId });
    return { id, number: row.estimateNumber, hash, snapshotId };
  }
  async function command(estimateId: string) {
    const review = await readInvoiceConversionReview(db, owner, permissionIds, { workspaceId, estimateId });
    return { workspaceId, estimateId, submissionId: randomUUID(), expectedVersion: review.expectedVersion,
      snapshotHash: review.snapshotHash, customerId: review.customer.id, expectedCustomerVersion: review.expectedCustomerVersion,
      parentType: review.parentType, parentId: review.parentId, expectedParentVersion: review.expectedParentVersion };
  }

  const source = await estimate();
  const review = await readInvoiceConversionReview(db, owner, permissionIds, { workspaceId, estimateId: source.id });
  assert.equal(review.customerAssociationUnverified, true);
  assert.equal(review.customer.id, customerId);
  const input = await command(source.id);
  const before = await db("estimates").where({ id: source.id }).first();
  const [first, retry] = await Promise.all([
    convertEstimateToInvoiceDraft(db, owner, permissionIds, input),
    convertEstimateToInvoiceDraft(db, owner, permissionIds, input),
  ]);
  assert.deepEqual(first, retry);
  assert.equal(first.state, "created");
  assert.ok(first.state === "created" && first.invoiceId);
  const invoiceId = first.invoiceId;
  const readExisting = () => readInvoiceConversionReview(db, owner, permissionIds,
    { workspaceId, estimateId: source.id }, { includeExistingInvoice: true });
  assert.deepEqual((await readExisting()).existingInvoice,
    { state: "draft", invoiceId });
  assert.deepEqual(await db("estimates").where({ id: source.id }).first(), before);
  const draft = await readInvoiceDraft(db, owner, permissionIds, { workspaceId, invoiceId });
  assert.equal(draft.values.details.recipientName, "Frozen recipient");
  assert.equal(draft.values.scope, "Frozen scope");
  assert.equal(draft.values.terms.paymentTerms, "Net 30");
  assert.equal(draft.values.terms.dueDate, "");
  assert.equal(draft.values.paymentLink, "");
  assert.equal(draft.values.internalNotes, "");
  assert.equal(draft.values.items[0].unit, "hours");
  assert.equal(Number((await db("invoices").where({ id: invoiceId }).first("totalCents")).totalCents), 10000);
  const provenance = await db("invoiceEstimateConversions").where({ workspaceId, estimateNumber: source.number }).first();
  assert.equal(provenance.estimateId, source.id);
  assert.equal(provenance.snapshotHash, source.hash);
  assert.equal(provenance.estimateRevision, 1);
  assert.deepEqual(await resolveInvoiceConversion(db, owner, permissionIds, input), { state: "created", invoiceId });
  await assert.rejects(resolveInvoiceConversion(db, office, permissionIds, input), InvoiceDraftConflictError);
  await assert.rejects(resolveInvoiceConversion(db, owner, permissionIds, { ...input, snapshotHash: "0".repeat(64) }),
    InvoiceDraftConflictError);

  const second = await estimate("job", source);
  const duplicate = await command(second.id);
  assert.deepEqual(await convertEstimateToInvoiceDraft(db, office, permissionIds, duplicate), { state: "duplicate" });
  assert.deepEqual(await resolveInvoiceConversion(db, office, permissionIds, duplicate), { state: "duplicate" });
  await assert.rejects(resolveInvoiceConversion(db, owner, permissionIds, duplicate), InvoiceDraftConflictError);
  assert.deepEqual(await resolveInvoiceConversion(db, office, permissionIds.filter(id => id !== "invoices.create"),
    duplicate), { state: "duplicate" });
  assert.equal((await db("invoices").where({ workspaceId })).length, 1);
  await assert.rejects(db("invoiceEstimateConversions").insert({ ...provenance, invoiceId: null }), { code: "23505" });
  const chatSource = await estimate("customer");
  const threadId = randomUUID();
  await db("chatThreads").insert({ id: threadId, ...owner });
  async function chatProposal(ref = chatSource.id) {
    const turnId = randomUUID();
    await db("chatTurns").insert({ id: turnId, threadId, ...owner, clientTurnId: randomUUID(),
      requestHash: "fixture", surfaceKey: "home", state: "running",
      leaseUntil: new Date(Date.now() + 60000), proposalFamilies: JSON.stringify([]) });
    await db("chatMessages").insert({ id: randomUUID(), turnId, role: "user", text: `Convert ${chatSource.id}` });
    try {
      const ticket = await proposeInvoiceChatConversion(db, owner, permissionIds, turnId,
        { request: { operation: "convert", estimateRef: ref } }, new AbortController().signal);
      const { id, actionType, estimateId, inputHash, authorizationVersion, snapshotHash } = ticket;
      return invoiceConversionChatBindingSchema.parse({ id, actionType, estimateId, inputHash, authorizationVersion, snapshotHash });
    } finally {
      await db("chatTurns").where({ id: turnId }).update({ state: "completed" });
    }
  }
  await assert.rejects(chatProposal(randomUUID()), /exact estimate/);
  const cancelledChat = await chatProposal();
  await operateInvoiceChatConversion(db, owner, permissionIds, { workspaceId, request: cancelledChat, decision: "cancel" });
  await assert.rejects(operateInvoiceChatConversion(db, owner, permissionIds,
    { workspaceId, request: cancelledChat, decision: "confirm" }), InvoiceDraftConflictError);
  const staleChat = await chatProposal();
  const confirmedChat = await chatProposal();
  const decision = { workspaceId, request: confirmedChat, decision: "confirm" };
  await assert.rejects(operateInvoiceChatConversion(db, office, permissionIds, decision), AuthorizationAccessError);
  await assert.rejects(operateInvoiceChatConversion(db, owner, permissionIds.filter(id => id !== "invoices.create"), decision),
    AuthorizationAccessError);
  await assert.rejects(readInvoiceChatConversion(db, owner, permissionIds, { ...confirmedChat, snapshotHash: "0".repeat(64) }),
    InvoiceDraftConflictError);
  assert.equal(await db("invoiceEstimateConversions").where({ workspaceId, estimateId: chatSource.id }).first(), undefined);
  const customerVersion = (await db("customers").where({ workspaceId, id: customerId }).first("version")).version;
  await db("customers").where({ workspaceId, id: customerId }).increment("version", 1);
  await assert.rejects(operateInvoiceChatConversion(db, owner, permissionIds, decision), InvoiceDraftConflictError);
  await db("customers").where({ workspaceId, id: customerId }).update({ version: customerVersion });
  const [chatFirst, chatRetry] = await Promise.all([
    operateInvoiceChatConversion(db, owner, permissionIds, decision),
    operateInvoiceChatConversion(db, owner, permissionIds, decision),
  ]);
  assert.deepEqual(chatFirst, chatRetry);
  assert.equal(chatFirst.view.receipt?.state, "created");
  assert.equal((await readInvoiceChatConversion(db, owner, permissionIds, confirmedChat)).ticket.state, "confirmed");
  await assert.rejects(operateInvoiceChatConversion(db, owner, permissionIds,
    { workspaceId, request: staleChat, decision: "confirm" }), InvoiceDraftConflictError);
  assert.equal((await db("invoiceEstimateConversions").where({ workspaceId, estimateId: chatSource.id })).length, 1);
  await db("customers").where({ workspaceId, id: customerId }).increment("version", 1);
  await assert.rejects(readInvoiceChatConversion(db, owner, permissionIds, confirmedChat), InvoiceDraftConflictError);
  await db("customers").where({ workspaceId, id: customerId }).update({ version: customerVersion });

  const cancel = await command((await estimate("customer")).id);
  assert.deepEqual(await resolveInvoiceConversion(db, owner, permissionIds, cancel), { state: "cancelled" });
  assert.deepEqual(await convertEstimateToInvoiceDraft(db, owner, permissionIds, cancel), { state: "cancelled" });
  await assert.rejects(resolveInvoiceConversion(db, owner, permissionIds, { ...cancel, expectedVersion: 999 }),
    InvoiceDraftConflictError);
  const ordinary = { workspaceId, submissionId: cancel.submissionId, customerId,
    parentType: "customer", parentId: customerId, values: draft.values };
  await assert.rejects(createInvoiceDraft(db, owner, permissionIds, ordinary), InvoiceDraftConflictError);
  await assert.rejects(resolveInvoiceDraftCreation(db, owner, permissionIds, ordinary), InvoiceDraftConflictError);
  assert.ok((await createInvoiceDraft(db, office, permissionIds, ordinary)).id);
  assert.deepEqual(await resolveInvoiceConversion(db, owner, permissionIds, cancel), { state: "cancelled" });
  const ordinaryInput = { ...ordinary, submissionId: randomUUID() };
  await createInvoiceDraft(db, owner, permissionIds, ordinaryInput);
  await assert.rejects(resolveInvoiceConversion(db, owner, permissionIds, { ...cancel, submissionId: ordinaryInput.submissionId }),
    InvoiceDraftConflictError);
  const ordinaryCancelled = { ...ordinary, submissionId: randomUUID() };
  await resolveInvoiceDraftCreation(db, owner, permissionIds, ordinaryCancelled);
  await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds,
    { ...cancel, submissionId: ordinaryCancelled.submissionId }), /cancelled/);
  const otherCancelled = await command((await estimate("customer")).id);
  assert.deepEqual(await resolveInvoiceConversion(db, office, permissionIds, otherCancelled), { state: "cancelled" });
  assert.equal((await convertEstimateToInvoiceDraft(db, owner, permissionIds, otherCancelled)).state, "created");
  assert.deepEqual(await resolveInvoiceConversion(db, office, permissionIds, otherCancelled), { state: "cancelled" });
  const revoked = await command((await estimate("customer")).id);
  const heldOffice = await loadWorkspaceAuthorization(db, office, permissionIds);
  await db("workspaceRolePolicies").where({ workspaceId, role: "office", permission: "invoices.create" }).delete();
  await assert.rejects(withWorkspaceAuthoritySnapshot(db, heldOffice, () =>
    convertEstimateToInvoiceDraft(db, office, permissionIds, revoked)), AuthorizationAccessError);
  await db("workspaceRolePolicies").insert({ workspaceId, role: "office", permission: "invoices.create", scope: "workspace" });

  const changed = await command((await estimate("lead")).id);
  await db("leads").where({ workspaceId, id: leadId }).update({ customerId: otherCustomerId, version: 2 });
  await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds, changed), InvoiceDraftConflictError);
  await db("leads").where({ workspaceId, id: leadId }).update({ customerId, version: 1 });
  await db("leads").where({ workspaceId, id: leadId }).update({ customerId: null });
  await assert.rejects(readInvoiceConversionReview(db, owner, permissionIds, { workspaceId, estimateId: changed.estimateId }),
    InvoiceDraftContextError);
  await db("leads").where({ workspaceId, id: leadId }).update({ customerId });
  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: db.fn.now() });
  await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds, changed), InvoiceDraftContextError);
  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
  await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds.filter(id => id !== "estimates.read"), changed),
    AuthorizationAccessError);
  await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds.filter(id => id !== "invoices.create"), changed),
    AuthorizationAccessError);
  await assert.rejects(resolveInvoiceConversion(db, owner, permissionIds.filter(id => id !== "invoices.read"), input),
    AuthorizationAccessError);
  await assert.rejects(readInvoiceConversionReview(db, { ...owner, workspaceId: randomUUID() }, permissionIds,
    { workspaceId, estimateId: source.id }), AuthorizationAccessError);
  await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds, { ...changed, snapshotHash: "0".repeat(64) }),
    InvoiceDraftConflictError);
  await db("estimates").where({ workspaceId, id: changed.estimateId }).update({ acceptedTotalCents: null });
  await assert.rejects(readInvoiceConversionReview(db, owner, permissionIds, { workspaceId, estimateId: changed.estimateId }),
    InvoiceDraftConflictError);
  await db("estimates").where({ workspaceId, id: changed.estimateId }).update({ acceptedTotalCents: 10000, version: 3 });
  await assert.rejects(readInvoiceConversionReview(db, owner, permissionIds, { workspaceId, estimateId: changed.estimateId }),
    InvoiceDraftConflictError);
  const bad = await estimate();
  const savedSnapshot = await db("estimate_snapshots").where({ id: bad.snapshotId }).first();
  await db("estimate_snapshots").where({ id: bad.snapshotId }).delete();
  await assert.rejects(readInvoiceConversionReview(db, owner, permissionIds, { workspaceId, estimateId: bad.id }),
    InvoiceDraftValidationError);
  await db("estimate_snapshots").insert({ ...savedSnapshot, content: JSON.stringify(savedSnapshot.content),
    contentHash: "0".repeat(64) });
  await assert.rejects(readInvoiceConversionReview(db, owner, permissionIds, { workspaceId, estimateId: bad.id }),
    InvoiceDraftValidationError);

  const concurrent = await command((await estimate("job")).id);
  const other = { ...concurrent, submissionId: randomUUID() };
  const outcomes = await Promise.all([
    convertEstimateToInvoiceDraft(db, owner, permissionIds, concurrent),
    convertEstimateToInvoiceDraft(db, office, permissionIds, other),
  ]);
  assert.deepEqual(outcomes.map(result => result.state).sort(), ["created", "duplicate"]);
  const actor = outcomes[0].state === "duplicate" ? owner : office;
  const duplicateCommand = outcomes[0].state === "duplicate" ? concurrent : other;
  assert.deepEqual(await resolveInvoiceConversion(db, actor, permissionIds, duplicateCommand), { state: "duplicate" });

  const race = await command((await estimate("customer")).id);
  const raceResults = await Promise.all([
    convertEstimateToInvoiceDraft(db, owner, permissionIds, race),
    resolveInvoiceConversion(db, owner, permissionIds, race),
  ]);
  assert.deepEqual(raceResults[0], raceResults[1]);

  const cancelledRace = await command((await estimate("customer")).id);
  let delayedCreate: ReturnType<typeof convertEstimateToInvoiceDraft> | undefined;
  await db.transaction(async trx => {
    await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    delayedCreate = convertEstimateToInvoiceDraft(db, owner, permissionIds, cancelledRace);
    assert.deepEqual(await resolveInvoiceConversion(trx, owner, permissionIds, cancelledRace), { state: "cancelled" });
  });
  assert.ok(delayedCreate);
  assert.deepEqual(await delayedCreate, { state: "cancelled" });
  const createdRace = await command((await estimate("customer")).id);
  let delayedResolution: ReturnType<typeof resolveInvoiceConversion> | undefined;
  let winningResult: Awaited<ReturnType<typeof convertEstimateToInvoiceDraft>> | undefined;
  await db.transaction(async trx => {
    await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    delayedResolution = resolveInvoiceConversion(db, owner, permissionIds, createdRace);
    winningResult = await convertEstimateToInvoiceDraft(trx, owner, permissionIds, createdRace);
  });
  assert.ok(delayedResolution);
  assert.deepEqual(await delayedResolution, winningResult);

  const rollback = await command((await estimate("customer")).id);
  const constraint = `conversion_rehearsal_${randomUUID().replaceAll("-", "")}`;
  try {
    await db.raw(db.raw('ALTER TABLE "invoiceConversionReceipts" ADD CONSTRAINT ?? CHECK ("submissionId" <> ?::uuid)',
      [constraint, rollback.submissionId]).toQuery());
    await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds, rollback), { code: "23514" });
    assert.equal(await db("invoices").where({ workspaceId, submissionId: rollback.submissionId }).first(), undefined);
    assert.equal(await db("invoiceEstimateConversions").where({ workspaceId, estimateId: rollback.estimateId }).first(), undefined);
  } finally { await db.raw('ALTER TABLE "invoiceConversionReceipts" DROP CONSTRAINT IF EXISTS ??', [constraint]); }
  assert.equal((await convertEstimateToInvoiceDraft(db, owner, permissionIds, rollback)).state, "created");

  await applyRuntimeGrants(db);
  await db.transaction(async trx => {
    await trx.raw("SET LOCAL ROLE ??", ["salesmora_web"]);
    const runtimeInput = await commandForTransaction(trx, owner, (await estimate("customer")).id);
    assert.equal((await convertEstimateToInvoiceDraft(trx, owner, permissionIds, runtimeInput)).state, "created");
  });
  for (const table of ["invoiceEstimateConversions", "invoiceConversionReceipts"]) {
    const { rows: [{ update, remove }] } = await db.raw<{ rows: { update: boolean; remove: boolean }[] }>(
      `SELECT has_table_privilege('salesmora_web', ?, 'UPDATE') AS update,
        has_table_privilege('salesmora_web', ?, 'DELETE') AS remove`, [`public."${table}"`, `public."${table}"`]);
    assert.equal(update, false);
    assert.equal(remove, false);
  }
  await db("workspaceEstimateSettings").insert({
    workspaceId, businessName: "Conversion business", address: "Street", phone: "555-0100",
    replyToEmail: "office@example.test", requireServiceAddress: false,
  });
  const invoiceQuery = { workspaceId, invoiceId };
  const issueDraft = await readInvoiceDraft(db, owner, permissionIds, invoiceQuery);
  await updateInvoiceDraft(db, owner, permissionIds, { ...invoiceQuery, expectedVersion: issueDraft.version,
    values: { ...issueDraft.values, terms: { ...issueDraft.values.terms, dueDate: "9999-12-31" } } });
  const invoiceReview = await readInvoiceIssuanceReview(db, owner, permissionIds, invoiceQuery);
  assert.ok(invoiceReview.reviewHash);
  await issueInvoice(db, owner, permissionIds, { ...invoiceQuery, expectedVersion: invoiceReview.version,
    reviewHash: invoiceReview.reviewHash, submissionId: randomUUID() });
  assert.deepEqual((await readExisting()).existingInvoice,
    { state: "issued", invoiceId });
  await assert.rejects(resolveInvoiceConversion(db, owner, permissionIds, input), InvoiceDraftConflictError);
  await assert.rejects(convertEstimateToInvoiceDraft(db, owner, permissionIds, input), InvoiceDraftConflictError);
  await db("invoices").where({ workspaceId, id: invoiceId }).delete();
  assert.equal(await db("invoiceIssuances").where(invoiceQuery).first(), undefined);
  assert.equal((await db("invoiceEstimateConversions").where({ workspaceId, estimateNumber: source.number }).first()).invoiceId, null);
  assert.deepEqual((await readExisting()).existingInvoice,
    { state: "unavailable" });
  await assert.rejects(resolveInvoiceConversion(db, owner, permissionIds, input), InvoiceDraftValidationError);
  assert.deepEqual(await convertEstimateToInvoiceDraft(db, owner, permissionIds, { ...duplicate, submissionId: randomUUID() }),
    { state: "duplicate" });

  await db("accounts").insert({ id: randomUUID(), userId: officeId, accountId: officeId, providerId: "credential",
    password: "fixture", createdAt: new Date(), updatedAt: new Date() });
  await requestAccountDeletion(db, officeId, workspaceId, `${officeId}@example.test`, async () => true);
  await db.transaction(async trx => {
    await trx.raw("SET LOCAL ROLE ??", ["salesmora_worker"]);
    await processAccountDeletions(trx);
  });
  assert.equal((await db("accountDeletionRequests").where({ userId: officeId }).first()).state, "completed");
  assert.equal((await db("invoiceConversionReceipts").where({ workspaceId, submissionId: duplicate.submissionId }).first()).actorId, null);
  assert.ok(await db("invoiceEstimateConversions").where({ workspaceId, estimateNumber: source.number }).first());
  const purgeDraft = await createInvoiceDraft(db, owner, permissionIds, {
    workspaceId, customerId, parentType: "customer", parentId: customerId, submissionId: randomUUID(),
    values: { ...issueDraft.values, terms: { ...issueDraft.values.terms, dueDate: "9999-12-31" } },
  });
  const purgeQuery = { workspaceId, invoiceId: purgeDraft.id };
  const purgeReview = await readInvoiceIssuanceReview(db, owner, permissionIds, purgeQuery);
  assert.ok(purgeReview.reviewHash);
  await issueInvoice(db, owner, permissionIds, { ...purgeQuery, expectedVersion: purgeReview.version,
    reviewHash: purgeReview.reviewHash, submissionId: randomUUID() });
  await db("accounts").insert({ id: randomUUID(), userId: ownerId, accountId: ownerId, providerId: "credential",
    password: "fixture", createdAt: new Date(), updatedAt: new Date() });
  await db("workspaceSubscriptions").insert({ workspaceId, catalogVersion: "test" });
  const processedWebhook = {
    id: `evt_${randomUUID()}`, type: "invoice.paid", objectId: "in_fixture",
    workspaceId, processedAt: new Date("2026-12-08T00:00:00Z"),
  };
  const pendingWebhook = { ...processedWebhook, id: `evt_${randomUUID()}`, processedAt: null };
  await db("billingWebhookEvents").insert([processedWebhook, pendingWebhook]);
  await requestAccountDeletion(db, ownerId, workspaceId, "Conversion fixture", async () => true);
  await db.transaction(async trx => {
    await trx.raw("SET LOCAL ROLE ??", ["salesmora_worker"]);
    await processAccountDeletions(trx);
  });
  assert.equal((await db("accountDeletionRequests").where({ userId: ownerId }).first()).state, "completed");
  assert.equal(await db("workspaceSubscriptions").where({ workspaceId }).first(), undefined);
  for (const webhook of [processedWebhook, pendingWebhook]) {
    assert.deepEqual(
      await db("billingWebhookEvents").where({ id: webhook.id }).first("id", "type", "objectId", "workspaceId", "processedAt"),
      { ...webhook, workspaceId: null },
    );
  }
  assert.equal(await db("invoiceEstimateConversions").where({ workspaceId }).first(), undefined);
  assert.equal(await db("invoiceConversionReceipts").where({ workspaceId }).first(), undefined);
  assert.equal(await db("invoiceIssuances").where({ workspaceId }).first(), undefined);
  assert.equal(await db("workspaceInvoiceCounters").where({ workspaceId }).first(), undefined);
}

async function commandForTransaction(db: Knex, identity: { workspaceId: string; userId: string }, estimateId: string) {
  const review = await readInvoiceConversionReview(db, identity, permissionIds, { workspaceId: identity.workspaceId, estimateId });
  return { workspaceId: identity.workspaceId, estimateId, submissionId: randomUUID(), expectedVersion: review.expectedVersion,
    snapshotHash: review.snapshotHash, customerId: review.customer.id, expectedCustomerVersion: review.expectedCustomerVersion,
    parentType: review.parentType, parentId: review.parentId, expectedParentVersion: review.expectedParentVersion };
}
