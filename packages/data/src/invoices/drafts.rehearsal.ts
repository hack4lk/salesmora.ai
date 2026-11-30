import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { permissionIds, type InvoiceDraftValues } from "@salesmora/contracts";
import { createDefaultWorkspacePolicy } from "@salesmora/domain";
import { AuthorizationAccessError, loadWorkspaceAuthorization, withWorkspaceAuthoritySnapshot } from "../authorization/store";
import { createInvoiceDraft, readInvoiceDraft, resolveInvoiceDraftCreation, updateInvoiceDraft, InvoiceDraftCancelledError, InvoiceDraftConflictError,
  InvoiceDraftContextError, InvoiceDraftValidationError } from "./drafts";
import { readInvoiceCreationSeed, readInvoiceIntake } from "./intake";
import { readInvoiceDraftList } from "./list";

export async function checkInvoiceDraftService(db: Knex) {
  const ownerId = randomUUID(), officeId = randomUUID(), fieldId = randomUUID(), workspaceId = randomUUID();
  for (const id of [ownerId, officeId, fieldId]) await db("users").insert({
    id, name: "Invoice service fixture", email: `${id}@example.test`, createdAt: new Date(), updatedAt: new Date(),
    termsVersion: "test", termsAcceptedAt: new Date(),
  });
  const policy = createDefaultWorkspacePolicy(workspaceId);
  for (const permission of ["invoices.read", "invoices.create", "invoices.update"] as const) {
    policy.grants.push({ role: "office", permission, scope: "workspace" });
  }
  await db.transaction(async trx => {
    await trx("workspaces").insert({ id: workspaceId, ownerId, businessName: "Invoice fixture",
      businessType: "test", postalCode: "", serviceRange: "" });
    await trx("workspaceMemberships").insert([
      { workspaceId, userId: ownerId, role: "owner" },
      { workspaceId, userId: officeId, role: "office" },
      { workspaceId, userId: fieldId, role: "field" },
    ]);
    await trx("workspacePolicies").insert({ workspaceId });
    await trx("workspaceRolePolicies").insert(policy.grants.map(grant => ({ workspaceId, ...grant })));
  });
  const customerId = randomUUID(), otherCustomerId = randomUUID(), leadId = randomUUID(), jobId = randomUUID();
  for (const id of [customerId, otherCustomerId]) await db("customers").insert({
    id, workspaceId, name: "Invoice customer", type: "person", companyName: "", email: "", phone: "",
    location: "", internalNotes: "",
  });
  await db("leads").insert({ id: leadId, workspaceId, customerId, createdBy: ownerId,
    submissionId: randomUUID(), submissionHash: "fixture", name: "Lead", email: "", phone: "", service: "",
    address: "", details: "", notes: "", source: "other", stage: "new" });
  await db("jobs").insert({ id: jobId, workspaceId, customerId, customerName: "Invoice customer", title: "Job",
    service: "", location: "", description: "" });
  const owner = { workspaceId, userId: ownerId };
  const office = { workspaceId, userId: officeId };
  const field = { workspaceId, userId: fieldId };
  const invoiceOnly = permissionIds.filter(id => !id.startsWith("estimates."));
  const intakeQuery = { workspaceId, kind: "customer", q: "Invoice customer" };
  assert.equal((await readInvoiceIntake(db, owner, invoiceOnly, intakeQuery)).length, 2);
  assert.equal((await readInvoiceIntake(db, owner, invoiceOnly, { ...intakeQuery, q: "%_" })).length, 0);
  assert.equal((await readInvoiceIntake(db, office, invoiceOnly, { ...intakeQuery, customerId })).length, 1);
  await assert.rejects(readInvoiceIntake(db, field, invoiceOnly, intakeQuery), AuthorizationAccessError);
  for (const permission of ["invoices.read", "invoices.create", "customers.read"] as const) {
    await assert.rejects(readInvoiceIntake(db, owner, invoiceOnly.filter(id => id !== permission), intakeQuery), AuthorizationAccessError);
  }
  await assert.rejects(readInvoiceIntake(db, owner, invoiceOnly, { ...intakeQuery, workspaceId: randomUUID() }), AuthorizationAccessError);
  for (const [parentType, parentId, sourcePermission] of [
    ["customer", customerId, "customers.read"], ["lead", leadId, "leads.read"], ["job", jobId, "jobs.read"],
  ] as const) {
    const selection = { workspaceId, customerId, parentType, parentId };
    const seed = await readInvoiceCreationSeed(db, owner, invoiceOnly, selection);
    assert.equal(seed.parent.id, parentId);
    assert.equal(seed.parent.customer?.id, customerId);
    assert.ok(seed.members.some(member => member.id === ownerId));
    await assert.rejects(readInvoiceCreationSeed(db, owner, invoiceOnly.filter(id => id !== sourcePermission), selection), AuthorizationAccessError);
    const records = await readInvoiceIntake(db, owner, invoiceOnly, { workspaceId, kind: parentType, q: "", customerId });
    assert.ok(records.some(row => row.id === parentId && row.customer?.id === customerId));
    if (parentType !== "customer") {
      await assert.rejects(readInvoiceIntake(db, owner, invoiceOnly.filter(id => id !== sourcePermission),
        { workspaceId, kind: parentType, q: "" }), AuthorizationAccessError);
    }
  }
  await assert.rejects(readInvoiceCreationSeed(db, owner, invoiceOnly.filter(id => id !== "invoices.create"),
    { workspaceId, customerId, parentType: "job", parentId: jobId }), AuthorizationAccessError);
  await assert.rejects(readInvoiceCreationSeed(db, { ...owner, workspaceId: randomUUID() }, invoiceOnly,
    { workspaceId, customerId, parentType: "job", parentId: jobId }), AuthorizationAccessError);
  await assert.rejects(readInvoiceCreationSeed(db, field, invoiceOnly, { workspaceId, customerId, parentType: "job", parentId: jobId }),
    AuthorizationAccessError);
  await assert.rejects(readInvoiceCreationSeed(db, owner, invoiceOnly, { workspaceId, customerId: otherCustomerId, parentType: "job", parentId: jobId }),
    InvoiceDraftContextError);
  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: db.fn.now() });
  await assert.rejects(readInvoiceCreationSeed(db, owner, invoiceOnly, { workspaceId, customerId, parentType: "customer", parentId: customerId }),
    InvoiceDraftContextError);
  assert.equal((await readInvoiceIntake(db, owner, invoiceOnly, { workspaceId, kind: "job", q: "" }))
    .find(row => row.id === jobId)?.customer, null);
  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
  await db("leads").where({ workspaceId, id: leadId }).update({ archivedAt: db.fn.now() });
  await assert.rejects(readInvoiceCreationSeed(db, owner, invoiceOnly, { workspaceId, customerId, parentType: "lead", parentId: leadId }),
    InvoiceDraftContextError);
  await db("leads").where({ workspaceId, id: leadId }).update({ archivedAt: null });
  const values: InvoiceDraftValues = {
    details: { name: "Invoice fixture", recipientName: "", recipientEmail: "", serviceAddress: "", ownerId },
    items: [{ description: "Repair", quantity: "1.005", unitPrice: ".5", taxable: true, included: false }],
    totals: { discount: { type: "none" }, taxRate: "8.875" },
    terms: { message: "", paymentTerms: "", termsNote: "", issueDate: "", dueDate: "2026-12-01" },
    scope: "", internalNotes: "Private fixture", paymentLink: "https://example.test/pay",
  };
  const input = { workspaceId, customerId, parentType: "customer", parentId: customerId,
    submissionId: randomUUID(), values };
  const created = await createInvoiceDraft(db, owner, permissionIds, input);
  assert.equal(created.version, 1);
  assert.deepEqual(await createInvoiceDraft(db, owner, permissionIds, input), created);
  await assert.rejects(createInvoiceDraft(db, office, permissionIds, input), InvoiceDraftConflictError);
  await assert.rejects(createInvoiceDraft(db, owner, permissionIds, { ...input, values: { ...values, scope: "Changed" } }), InvoiceDraftConflictError);
  const query = { workspaceId, invoiceId: created.id };
  const first = await readInvoiceDraft(db, owner, permissionIds, query);
  assert.equal(first.canEdit, true);
  assert.equal(first.values.terms.dueDate, "2026-12-01");
  assert.equal(first.values.items[0].unitPrice, "0.50");
  assert.equal(first.values.internalNotes, "Private fixture");
  assert.equal(Number((await db("invoices").where({ id: created.id }).first("totalCents")).totalCents), 54);
  assert.equal((await readInvoiceDraft(db, office, permissionIds, query)).canEdit, true);
  await assert.rejects(readInvoiceDraft(db, field, permissionIds, query), AuthorizationAccessError);
  await assert.rejects(createInvoiceDraft(db, field, permissionIds, { ...input, submissionId: randomUUID() }), AuthorizationAccessError);
  await assert.rejects(readInvoiceDraft(db, owner, permissionIds.filter(id => id !== "invoices.read"), query), AuthorizationAccessError);
  await assert.rejects(updateInvoiceDraft(db, office, permissionIds.filter(id => id !== "invoices.update"),
    { ...query, expectedVersion: 1, values }), AuthorizationAccessError);
  assert.equal((await readInvoiceDraft(db, owner, permissionIds.filter(id => id !== "customers.read"), query)).canEdit, false);
  await assert.rejects(readInvoiceDraft(db, { ...owner, workspaceId: randomUUID() }, permissionIds, query), AuthorizationAccessError);
  assert.deepEqual(await resolveInvoiceDraftCreation(db, owner, permissionIds, input), { state: "created", invoiceId: created.id });
  await assert.rejects(resolveInvoiceDraftCreation(db, office, permissionIds, input), InvoiceDraftConflictError);
  await assert.rejects(resolveInvoiceDraftCreation(db, owner, permissionIds, { ...input, values: { ...values, scope: "Changed" } }), InvoiceDraftConflictError);
  await assert.rejects(resolveInvoiceDraftCreation(db, field, permissionIds, input), AuthorizationAccessError);
  await assert.rejects(resolveInvoiceDraftCreation(db, owner, permissionIds.filter(id => id !== "invoices.read"), input), AuthorizationAccessError);
  await assert.rejects(resolveInvoiceDraftCreation(db, { ...owner, workspaceId: randomUUID() }, permissionIds, input), AuthorizationAccessError);

  const cancelledInput = { ...input, submissionId: randomUUID() };
  assert.deepEqual(await resolveInvoiceDraftCreation(db, owner, permissionIds, cancelledInput), { state: "cancelled" });
  assert.deepEqual(await resolveInvoiceDraftCreation(db, owner, permissionIds, cancelledInput), { state: "cancelled" });
  await assert.rejects(createInvoiceDraft(db, owner, permissionIds, cancelledInput), InvoiceDraftCancelledError);
  const otherActorInput = { ...input, submissionId: randomUUID() };
  assert.deepEqual(await resolveInvoiceDraftCreation(db, office, permissionIds, otherActorInput), { state: "cancelled" });
  assert.ok((await createInvoiceDraft(db, owner, permissionIds, otherActorInput)).id);
  await assert.rejects(resolveInvoiceDraftCreation(db, office, permissionIds, otherActorInput), InvoiceDraftConflictError);

  const delayedInput = { ...input, submissionId: randomUUID() };
  let delayedCreate: ReturnType<typeof createInvoiceDraft> | undefined;
  await db.transaction(async trx => {
    await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    delayedCreate = createInvoiceDraft(db, owner, permissionIds, delayedInput);
    assert.deepEqual(await resolveInvoiceDraftCreation(trx, owner, permissionIds, delayedInput), { state: "cancelled" });
  });
  assert.ok(delayedCreate);
  await assert.rejects(delayedCreate, InvoiceDraftCancelledError);
  assert.equal(await db("invoices").where({ workspaceId, submissionId: delayedInput.submissionId }).first("id"), undefined);

  const winningInput = { ...input, submissionId: randomUUID() };
  let delayedResolution: ReturnType<typeof resolveInvoiceDraftCreation> | undefined;
  let winningId = "";
  await db.transaction(async trx => {
    await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id");
    delayedResolution = resolveInvoiceDraftCreation(db, owner, permissionIds, winningInput);
    winningId = (await createInvoiceDraft(trx, owner, permissionIds, winningInput)).id;
  });
  assert.ok(delayedResolution);
  assert.deepEqual(await delayedResolution, { state: "created", invoiceId: winningId });

  const changed: InvoiceDraftValues = { ...values, details: { ...values.details, ownerId: officeId },
    scope: "Updated scope", paymentLink: undefined };
  const update = { ...query, expectedVersion: 1, values: changed };
  const concurrent = await Promise.allSettled([
    updateInvoiceDraft(db, owner, permissionIds, update),
    updateInvoiceDraft(db, office, permissionIds, update),
  ]);
  assert.equal(concurrent.filter(result => result.status === "fulfilled").length, 1);
  const failure = concurrent.find(result => result.status === "rejected");
  assert.ok(failure?.status === "rejected" && failure.reason instanceof InvoiceDraftConflictError);
  const second = await readInvoiceDraft(db, owner, permissionIds, query);
  assert.equal(second.version, 2);
  assert.equal(second.values.details.ownerId, officeId);
  assert.equal(second.values.scope, "Updated scope");
  assert.equal(second.values.paymentLink, values.paymentLink);
  assert.deepEqual(await createInvoiceDraft(db, owner, permissionIds, input), created);
  const heldOffice = await loadWorkspaceAuthorization(db, office, permissionIds);
  await db("workspaceRolePolicies").where({ workspaceId, role: "office", permission: "invoices.update" }).delete();
  await assert.rejects(withWorkspaceAuthoritySnapshot(db, heldOffice, () =>
    updateInvoiceDraft(db, office, permissionIds, { ...update, expectedVersion: 2 })), AuthorizationAccessError);
  await db("workspaceRolePolicies").insert({ workspaceId, role: "office", permission: "invoices.update", scope: "workspace" });
  await assert.rejects(updateInvoiceDraft(db, owner, permissionIds, { ...update, expectedVersion: 2,
    values: { ...changed, details: { ...changed.details, ownerId: randomUUID() } } }), InvoiceDraftValidationError);
  await assert.rejects(updateInvoiceDraft(db, owner, permissionIds, { ...update, expectedVersion: 2,
    values: { ...changed, items: [{ ...values.items[0], quantity: "1.0001" }] } }), InvoiceDraftValidationError);
  await assert.rejects(updateInvoiceDraft(db, owner, permissionIds, { ...update, expectedVersion: 2,
    values: { ...changed, totals: { discount: { type: "amount", value: "1.00" }, taxRate: "0" } } }), InvoiceDraftValidationError);
  assert.equal((await readInvoiceDraft(db, owner, permissionIds, query)).version, 2);

  const materialId = randomUUID();
  await db("materialCatalog").insert({ id: materialId, workspaceId, name: "Verified material", unit: "box", sku: "FIXTURE" });
  const materialValues: InvoiceDraftValues = { ...changed, items: [{ ...values.items[0], catalog: {
    id: materialId, name: "Untrusted name", unit: "each", sku: "UNTRUSTED",
  } }] };
  await assert.rejects(updateInvoiceDraft(db, owner, permissionIds.filter(id => id !== "materials.read"),
    { ...query, expectedVersion: 2, values: materialValues }), AuthorizationAccessError);
  assert.equal((await readInvoiceDraft(db, owner, permissionIds, query)).version, 2);
  await updateInvoiceDraft(db, owner, permissionIds, { ...query, expectedVersion: 2, values: materialValues });
  const materialDraft = await readInvoiceDraft(db, owner, permissionIds, query);
  assert.deepEqual(materialDraft.values.items[0].catalog, { id: materialId, name: "Verified material", unit: "box", sku: "FIXTURE" });
  await db("invoice_items").where({ workspaceId, invoiceId: created.id }).update({ catalogName: null });
  await assert.rejects(readInvoiceDraft(db, owner, permissionIds, query), InvoiceDraftValidationError);
  await db("invoice_items").where({ workspaceId, invoiceId: created.id }).update({ catalogName: "Verified material" });
  await db("materialCatalog").where({ id: materialId, workspaceId }).update({ archivedAt: db.fn.now() });
  await assert.rejects(updateInvoiceDraft(db, owner, permissionIds, { ...query, expectedVersion: 3, values: materialValues }),
    InvoiceDraftValidationError);
  assert.equal((await readInvoiceDraft(db, owner, permissionIds, query)).version, 3);
  await updateInvoiceDraft(db, owner, permissionIds, { ...query, expectedVersion: 3, values: { ...changed, items: [] } });
  assert.deepEqual((await readInvoiceDraft(db, owner, permissionIds, query)).values.items, []);

  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: db.fn.now() });
  assert.equal((await readInvoiceDraft(db, owner, permissionIds, query)).canEdit, false);
  assert.deepEqual(await resolveInvoiceDraftCreation(db, owner, permissionIds, input), { state: "created", invoiceId: created.id });
  await assert.rejects(updateInvoiceDraft(db, owner, permissionIds, { ...update, expectedVersion: 4 }), InvoiceDraftContextError);
  await assert.rejects(createInvoiceDraft(db, owner, permissionIds, { ...input, submissionId: randomUUID() }), InvoiceDraftContextError);
  await db("customers").where({ workspaceId, id: customerId }).update({ archivedAt: null });
  assert.equal((await readInvoiceDraft(db, owner, permissionIds, query)).canEdit, true);

  for (const [parentType, parentId, table] of [["lead", leadId, "leads"], ["job", jobId, "jobs"]] as const) {
    const linked = await createInvoiceDraft(db, owner, permissionIds, { ...input, parentType, parentId, submissionId: randomUUID() });
    const linkedQuery = { workspaceId, invoiceId: linked.id };
    const sourcePermission = parentType === "lead" ? "leads.read" : "jobs.read";
    await assert.rejects(createInvoiceDraft(db, owner, permissionIds.filter(id => id !== sourcePermission),
      { ...input, parentType, parentId, submissionId: randomUUID() }), AuthorizationAccessError);
    await db(table).where({ workspaceId, id: parentId }).update({ customerId: otherCustomerId });
    await assert.rejects(createInvoiceDraft(db, owner, permissionIds,
      { ...input, parentType, parentId, submissionId: randomUUID() }), InvoiceDraftContextError);
    const stale = await readInvoiceDraft(db, owner, permissionIds, linkedQuery);
    assert.equal(stale.customerId, customerId);
    assert.equal(stale.canEdit, false);
    assert.equal(stale.contextState, "changed");
    await assert.rejects(updateInvoiceDraft(db, owner, permissionIds, { ...linkedQuery, expectedVersion: 1, values }), InvoiceDraftContextError);
    await db(table).where({ workspaceId, id: parentId }).update({ customerId });
    assert.equal((await readInvoiceDraft(db, owner, permissionIds, linkedQuery)).canEdit, true);
  }

  await db.transaction(async trx => {
    await trx.raw("SET LOCAL ROLE ??", ["salesmora_web"]);
    const list = await readInvoiceDraftList(trx, owner, invoiceOnly,
      { workspaceId, search: "Invoice fixture", parent: "all", page: 1, pageSize: 25 });
    assert.ok(list.total > 0);
    assert.ok(list.rows.some(row => row.name === "Invoice fixture"));
    assert.ok((await readInvoiceIntake(trx, owner, invoiceOnly, intakeQuery)).some(row => row.id === customerId));
    assert.equal((await readInvoiceCreationSeed(trx, owner, invoiceOnly,
      { workspaceId, customerId, parentType: "job", parentId: jobId })).parent.id, jobId);
    const saved = await createInvoiceDraft(trx, owner, permissionIds, { ...input, submissionId: randomUUID() });
    const runtimeQuery = { workspaceId, invoiceId: saved.id };
    assert.equal((await readInvoiceDraft(trx, owner, permissionIds, runtimeQuery)).values.details.name, values.details.name);
    assert.equal((await updateInvoiceDraft(trx, owner, permissionIds, {
      ...runtimeQuery, expectedVersion: 1, values: { ...values, scope: "Runtime update" },
    })).version, 2);
    const runtimeInput = { ...input, submissionId: randomUUID() };
    assert.deepEqual(await resolveInvoiceDraftCreation(trx, owner, permissionIds, runtimeInput), { state: "cancelled" });
    await assert.rejects(createInvoiceDraft(trx, owner, permissionIds, runtimeInput), InvoiceDraftCancelledError);
  });
}
