import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { permissionIds, type InvoiceDraftValues } from "@salesmora/contracts";
import {
  AuthorizationAccessError,
  initializeWorkspacePolicy,
  withWorkspaceAuthorization,
  type WorkspaceIdentity,
} from "../authorization/store";
import { invoiceReportEvidence, readInvoiceReportWithAuthorityInTransaction } from "../reports/invoice-read";
import { createInvoiceReportCSVExport, previewInvoiceReportExport } from "../reports/invoice-export";
import type { InvoiceReportQuery } from "@salesmora/contracts";
import { addCalendarDays } from "@salesmora/domain";
import {
  createInvoiceDraft,
  InvoiceDraftConflictError,
} from "./drafts";
import { issueInvoice, readInvoiceIssuanceReview } from "./issuance";
import {
  InvoicePaymentConflictError,
  InvoicePaymentValidationError,
  mutateInvoicePayment,
  readInvoicePayment,
} from "./payments";
import { readInvoiceList } from "./list";
import { readInvoiceVoid, voidInvoice } from "./void";

export async function checkInvoicePaymentService(db: Knex) {
  const workspaceId = randomUUID();
  const ownerId = randomUUID();
  const officeId = randomUUID();
  const fieldId = randomUUID();
  const customerId = randomUUID();
  for (const id of [ownerId, officeId, fieldId]) {
    await db("users").insert({
      id,
      name: id === officeId ? "Payment office" : "Payment fixture",
      email: `${id}@example.test`,
      createdAt: new Date(),
      updatedAt: new Date(),
      termsVersion: "test",
      termsAcceptedAt: new Date(),
    });
  }
  await db.transaction(async trx => {
    await trx("workspaces").insert({
      id: workspaceId,
      ownerId,
      businessName: "Payment fixture",
      businessType: "test",
      postalCode: "",
      serviceRange: "",
    });
    await trx("workspaceMemberships").insert([
      { workspaceId, userId: ownerId, role: "owner" },
      { workspaceId, userId: officeId, role: "office" },
      { workspaceId, userId: fieldId, role: "field" },
    ]);
    await initializeWorkspacePolicy(trx, { workspaceId, userId: ownerId });
    await trx("workspaceEstimateSettings").insert({
      workspaceId,
      businessName: "Payment business",
      address: "123 Main St",
      phone: "555-0100",
      replyToEmail: "office@example.test",
      requireServiceAddress: false,
    });
  });
  await db("customers").insert({
    id: customerId,
    workspaceId,
    name: "Payment customer",
    type: "person",
    companyName: "",
    email: "",
    phone: "",
    location: "",
    internalNotes: "",
  });

  const owner: WorkspaceIdentity = { workspaceId, userId: ownerId };
  const office: WorkspaceIdentity = { workspaceId, userId: officeId };
  const field: WorkspaceIdentity = { workspaceId, userId: fieldId };
  const { today } = await db("workspaces").where({ id: workspaceId })
    .select(db.raw(`to_char(now() AT TIME ZONE timezone, 'YYYY-MM-DD') AS today`)).first<{ today: string }>() ?? {};
  if (!today) throw new Error("Invoice report test clock is unavailable.");
  const firstPaymentDate = addCalendarDays(today, -2);
  const nextPaymentDate = addCalendarDays(today, -1);
  const reportQuery: InvoiceReportQuery = { workspaceId, view: "invoiced", selected: "issued",
    period: { from: addCalendarDays(today, -29), to: today }, page: 1, pageSize: 25 };
  const report = (identity: WorkspaceIdentity, selection: InvoiceReportQuery, enabled = permissionIds) =>
    withWorkspaceAuthorization(db, identity, enabled, false,
      (trx, context) => readInvoiceReportWithAuthorityInTransaction(trx, context, selection));
  const values: InvoiceDraftValues = {
    details: {
      name: "=Payment test",
      recipientName: "Payment customer",
      recipientEmail: "",
      serviceAddress: "",
      ownerId,
    },
    items: [{
      description: "Service",
      quantity: "1",
      unitPrice: "100",
      taxable: false,
      included: false,
    }],
    totals: { discount: { type: "none" }, taxRate: "0" },
    terms: {
      message: "",
      paymentTerms: "",
      termsNote: "",
      issueDate: "",
      dueDate: "9999-12-31",
    },
    scope: "Payment service rehearsal",
    internalNotes: "Private",
    paymentLink: "",
  };
  const createAndIssue = async (discount: InvoiceDraftValues["totals"]["discount"] = { type: "none" }, dueDate = "9999-12-31") => {
    const draft = await createInvoiceDraft(db, owner, permissionIds, {
      workspaceId,
      customerId,
      parentType: "customer",
      parentId: customerId,
      submissionId: randomUUID(),
      values: { ...values, terms: { ...values.terms, dueDate }, totals: { discount, taxRate: "0" } },
    });
    const query = { workspaceId, invoiceId: draft.id };
    const review = await readInvoiceIssuanceReview(db, owner, permissionIds, query);
    assert.ok(review.reviewHash);
    const issued = await issueInvoice(db, owner, permissionIds, {
      ...query,
      expectedVersion: review.version,
      reviewHash: review.reviewHash,
      submissionId: randomUUID(),
    });
    return { query, issued };
  };

  const { query, issued } = await createAndIssue();
  const list = (view: "all" | "paid" | "unpaid") => readInvoiceList(db, owner, permissionIds, {
    workspaceId, search: "", parent: "all", page: 1, pageSize: 25, view,
  });
  const before = await readInvoicePayment(db, owner, permissionIds, query);
  assert.equal(before.status, "unpaid");
  assert.equal(before.totalCents, 10000);
  assert.equal(before.canManagePayments, true);
  assert.equal((await list("unpaid")).total, 1);
  assert.equal((await list("paid")).total, 0);
  const initialReport = await report(owner, reportQuery);
  assert.equal(initialReport.report.view, "invoiced");
  if (initialReport.report.view !== "invoiced") throw new Error("Unexpected report view.");
  assert.equal(initialReport.report.issued.count, 1);
  assert.equal(initialReport.report.issued.money.kind, "unavailable");
  assert.equal(initialReport.report.evidence.rows[0]?.totalCents, null);
  assert.equal((await report(owner, { ...reportQuery, view: "outstanding", selected: "outstanding" })).report.evidence.total, 1);
  await assert.rejects(report(field, reportQuery), AuthorizationAccessError);
  await assert.rejects(report(owner, { ...reportQuery, workspaceId: randomUUID() }), AuthorizationAccessError);

  await db("workspaceRolePolicies").insert({
    workspaceId,
    role: "office",
    permission: "invoices.read",
    scope: "workspace",
  });
  const officeBeforeGrant = await readInvoicePayment(db, office, permissionIds, query);
  assert.equal(officeBeforeGrant.canManagePayments, false);
  assert.equal((await report(office, reportQuery)).report.evidence.total, 1);
  await db("workspaceRolePolicies").where({ workspaceId, role: "office", permission: "reports.read" }).update({ scope: "assigned" });
  await assert.rejects(report(office, reportQuery), AuthorizationAccessError);
  await db("workspaceRolePolicies").where({ workspaceId, role: "office", permission: "reports.read" }).update({ scope: "workspace" });
  await assert.rejects(mutateInvoicePayment(db, office, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "record",
    paymentDate: nextPaymentDate,
  }), AuthorizationAccessError);
  await db("workspaceRolePolicies").insert({
    workspaceId,
    role: "office",
    permission: "invoices.paymentRecord",
    scope: "workspace",
  });

  const recorded = await mutateInvoicePayment(db, office, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "record",
    paymentDate: firstPaymentDate,
  });
  assert.equal(recorded.action, "recorded");
  const paid = await readInvoicePayment(db, owner, permissionIds, query);
  assert.equal(paid.status, "paid");
  assert.equal((await list("unpaid")).total, 0);
  const paidList = await list("paid");
  assert.equal(paidList.total, 1);
  assert.equal(paidList.rows[0]?.id, query.invoiceId);
  assert.equal(paidList.rows[0]?.status, "paid");
  assert.equal((await list("all")).rows.find(row => row.id === query.invoiceId)?.status, "paid");
  assert.equal(paid.paymentDate, firstPaymentDate);
  assert.equal(paid.recordedBy, "Payment office");
  const paidReportQuery: InvoiceReportQuery = { ...reportQuery, view: "paid", selected: "paid" };
  assert.equal((await report(owner, paidReportQuery)).report.evidence.total, 1);
  assert.equal((await report(owner, { ...reportQuery, view: "outstanding", selected: "outstanding" })).report.evidence.total, 0);
  const firstPaymentId = paid.currentPaymentId;
  assert.ok(firstPaymentId);
  assert.equal(paid.history[0].amountCents, 10000);
  await assert.rejects(mutateInvoicePayment(db, owner, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "record",
    paymentDate: nextPaymentDate,
  }), InvoicePaymentConflictError);

  const reversed = await mutateInvoicePayment(db, office, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "reverse",
    expectedPaymentId: firstPaymentId,
    reason: "Duplicate entry",
  });
  assert.equal(reversed.action, "reversed");
  const unpaid = await readInvoicePayment(db, owner, permissionIds, query);
  assert.equal(unpaid.status, "unpaid");
  assert.equal((await list("unpaid")).total, 1);
  assert.equal((await list("paid")).total, 0);
  assert.equal((await report(owner, paidReportQuery)).report.evidence.total, 0);
  assert.equal(unpaid.currentPaymentId, null);
  assert.equal(unpaid.history.find(entry => entry.action === "reversed")?.reason, "Duplicate entry");

  const secondRecord = await mutateInvoicePayment(db, owner, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "record",
    paymentDate: nextPaymentDate,
  });
  await assert.rejects(mutateInvoicePayment(db, office, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "reverse",
    expectedPaymentId: firstPaymentId,
    reason: "Stale page",
  }), InvoicePaymentConflictError);
  assert.equal((await readInvoicePayment(db, owner, permissionIds, query)).currentPaymentId, secondRecord.eventId);

  const fallbackRecord = await mutateInvoicePayment(db, owner, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "reverse",
    expectedPaymentId: secondRecord.eventId,
    reason: "Replacing the test payment",
  });
  assert.equal(fallbackRecord.action, "reversed");
  await mutateInvoicePayment(db, office, permissionIds, {
    workspaceId,
    invoiceId: query.invoiceId,
    expectedSnapshotHash: issued.snapshotHash,
    action: "record",
    paymentDate: nextPaymentDate,
  });
  await db("workspaceMemberships").where({ workspaceId, userId: officeId }).delete();
  assert.equal((await readInvoicePayment(db, owner, permissionIds, query)).recordedBy, "Former member");

  const zero = await createAndIssue({ type: "percent", value: "100" });
  const noPayment = await readInvoicePayment(db, owner, permissionIds, zero.query);
  assert.equal(noPayment.status, "noPaymentRequired");
  await assert.rejects(mutateInvoicePayment(db, owner, permissionIds, {
    workspaceId,
    invoiceId: zero.query.invoiceId,
    expectedSnapshotHash: zero.issued.snapshotHash,
    action: "record",
    paymentDate: nextPaymentDate,
  }), InvoicePaymentValidationError);
  await assert.rejects(readInvoicePayment(db, field, permissionIds, query), AuthorizationAccessError);
  const withoutPaymentPermission = permissionIds.filter(id => id !== "invoices.paymentRecord");
  await assert.rejects(mutateInvoicePayment(db, owner, withoutPaymentPermission, {
    workspaceId,
    invoiceId: zero.query.invoiceId,
    expectedSnapshotHash: zero.issued.snapshotHash,
    action: "record",
    paymentDate: nextPaymentDate,
  }), AuthorizationAccessError);

  const concurrent = await createAndIssue();
  const commands = [0, 1].map(() => mutateInvoicePayment(db, owner, permissionIds, {
    workspaceId,
    invoiceId: concurrent.query.invoiceId,
    expectedSnapshotHash: concurrent.issued.snapshotHash,
    action: "record" as const,
    paymentDate: nextPaymentDate,
  }));
  const results = await Promise.allSettled(commands);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const rejected = results.find(result => result.status === "rejected");
  assert.ok(rejected?.status === "rejected" && rejected.reason instanceof InvoiceDraftConflictError);
  assert.equal((await readInvoicePayment(db, owner, permissionIds, concurrent.query)).status, "paid");

  const command = (invoice: typeof concurrent, reason = "Duplicate invoice") => ({
    ...invoice.query, expectedSnapshotHash: invoice.issued.snapshotHash, reason,
  });
  await assert.rejects(voidInvoice(db, owner, permissionIds, command(concurrent)), InvoiceDraftConflictError);
  await assert.rejects(voidInvoice(db, field, permissionIds, command(concurrent)), AuthorizationAccessError);
  await assert.rejects(voidInvoice(db, { ...owner, workspaceId: randomUUID() }, permissionIds,
    command(concurrent)), AuthorizationAccessError);
  await assert.rejects(voidInvoice(db, owner, permissionIds.filter(id => id !== "invoices.void"),
    command(zero)), AuthorizationAccessError);
  assert.equal((await readInvoiceVoid(db, owner, permissionIds, zero.query)).status, "noPaymentRequired");
  await voidInvoice(db, owner, permissionIds, command(zero));
  assert.equal((await readInvoiceVoid(db, owner, permissionIds, zero.query)).status, "void");
  assert.equal((await readInvoicePayment(db, owner, permissionIds, zero.query)).status, "void");
  assert.equal((await list("all")).rows.find(row => row.id === zero.query.invoiceId)?.status, "void");
  const voidReport = await report(owner, { ...reportQuery, selected: "voided" });
  assert.equal(voidReport.report.view, "invoiced");
  if (voidReport.report.view !== "invoiced") throw new Error("Unexpected report view.");
  assert.equal(voidReport.report.voided.count, 1);
  assert.equal(voidReport.report.evidence.rows[0]?.invoiceId, zero.query.invoiceId);
  await assert.rejects(voidInvoice(db, owner, permissionIds, command(zero)), InvoiceDraftConflictError);

  await db("workspaceMemberships").insert({ workspaceId, userId: officeId, role: "office" });
  const eligible = await createAndIssue();
  await assert.rejects(voidInvoice(db, office, permissionIds, command(eligible)), AuthorizationAccessError);
  await db("workspaceRolePolicies").insert({
    workspaceId, role: "office", permission: "invoices.void", scope: "workspace",
  });
  assert.equal((await readInvoiceVoid(db, office, permissionIds, eligible.query)).canVoid, true);
  await voidInvoice(db, office, permissionIds, command(eligible, "  Duplicate  "));
  const audit = await db("invoiceVoids").where(eligible.query).first();
  assert.equal(audit.reason, "Duplicate");
  assert.equal(audit.actorId, officeId);
  assert.equal((await readInvoicePayment(db, owner, permissionIds, eligible.query)).canManagePayments, false);
  assert.equal((await list("unpaid")).rows.some(row => row.id === eligible.query.invoiceId), false);
  await assert.rejects(mutateInvoicePayment(db, owner, permissionIds, {
    ...eligible.query, expectedSnapshotHash: eligible.issued.snapshotHash,
    action: "record", paymentDate: nextPaymentDate,
  }), InvoicePaymentConflictError);
  await db("workspaceRolePolicies").insert([
    { workspaceId, role: "owner", permission: "reports.export", scope: "enabled" },
    { workspaceId, role: "owner", permission: "reports.financial.read", scope: "enabled" },
  ]);
  const financialReport = await report(owner, { ...reportQuery, selected: "voided" });
  assert.equal(financialReport.report.view, "invoiced");
  if (financialReport.report.view !== "invoiced") throw new Error("Unexpected report view.");
  assert.deepEqual(financialReport.report.voided.money, { kind: "available", cents: 10000 });
  const exportInput = { query: { ...reportQuery, selected: "voided" as const }, dataset: "evidence" as const };
  const preview = await previewInvoiceReportExport(db, owner, permissionIds, exportInput);
  assert.equal(preview.count, financialReport.report.voided.count);
  assert.ok(preview.columns.includes("total_cents"));
  const exported = await createInvoiceReportCSVExport(db, owner, permissionIds, exportInput);
  const csv = await new Response(exported.stream).text();
  assert.match(csv, /"'=Payment test"/);
  assert.equal((await exported.completion).outcome, "completed");
  assert.equal((await db("reportExportAudit").where({ id: exported.id }).first()).outcome, "completed");
  const summaryExport = await createInvoiceReportCSVExport(db, owner, permissionIds, { ...exportInput, dataset: "summary" });
  const summaryCsv = await new Response(summaryExport.stream).text();
  assert.equal((await summaryExport.completion).outcome, "completed");
  assert.match(summaryCsv, /"issued_count","voided_count","selected_count","issued_cents","voided_cents","selected_cents"/);
  assert.match(summaryCsv, /"2","2","2","20000","10000","10000"/);
  const redacted = await previewInvoiceReportExport(db, owner,
    permissionIds.filter(id => id !== "reports.financial.read"), exportInput);
  assert.equal(redacted.canReadMoney, false);
  assert.equal(redacted.columns.includes("total_cents"), false);
  const redactedExport = await createInvoiceReportCSVExport(db, owner,
    permissionIds.filter(id => id !== "reports.financial.read"), exportInput);
  const redactedCsv = await new Response(redactedExport.stream).text();
  assert.equal((await redactedExport.completion).outcome, "completed");
  assert.equal(redactedCsv.includes("total_cents"), false);
  assert.equal(redactedCsv.includes('"10000"'), false);
  await assert.rejects(previewInvoiceReportExport(db, owner,
    permissionIds.filter(id => id !== "reports.export"), exportInput), AuthorizationAccessError);

  const racing = await createAndIssue();
  const race = await Promise.allSettled([
    voidInvoice(db, owner, permissionIds, command(racing)),
    mutateInvoicePayment(db, owner, permissionIds, {
      ...racing.query, expectedSnapshotHash: racing.issued.snapshotHash,
      action: "record", paymentDate: nextPaymentDate,
    }),
  ]);
  assert.equal(race.filter(result => result.status === "fulfilled").length, 1);
  const raceFailure = race.find(result => result.status === "rejected");
  assert.ok(raceFailure?.status === "rejected" && raceFailure.reason instanceof InvoiceDraftConflictError);
  const raceStatus = (await readInvoiceVoid(db, owner, permissionIds, racing.query)).status;
  assert.ok(raceStatus === "paid" || raceStatus === "void");
  const due = await createAndIssue({ type: "none" }, today);
  await withWorkspaceAuthorization(db, owner, permissionIds, false, async (trx, context) => {
    const timezone = (await trx("workspaces").where({ id: workspaceId }).first<{ timezone: string }>("timezone"))?.timezone;
    if (!timezone) throw new Error("Invoice report test timezone is unavailable.");
    const rows = [];
    for await (const row of invoiceReportEvidence(trx, context, addCalendarDays(today, 1), timezone, true)) rows.push(row);
    assert.ok(rows.some(row => row.invoiceId === due.query.invoiceId && row.kind === "overdue"));
    assert.ok(rows.some(row => row.invoiceId === due.query.invoiceId && row.kind === "outstanding"));
  });
  await mutateInvoicePayment(db, owner, permissionIds, {
    ...due.query, expectedSnapshotHash: due.issued.snapshotHash,
    action: "record", paymentDate: addCalendarDays(today, 1),
  });
  const afterFuturePayment = await report(owner, { ...reportQuery, view: "outstanding", selected: "outstanding" });
  assert.ok(afterFuturePayment.report.evidence.rows.every(row => row.invoiceId !== due.query.invoiceId));
  for (let i = 0; i < 26; i++) await createAndIssue();
  const firstPage = await report(owner, reportQuery);
  const lastPage = await report(owner, { ...reportQuery, page: 100 });
  assert.equal(firstPage.report.evidence.rows.length, 25);
  assert.equal(lastPage.report.evidence.page, Math.ceil(lastPage.report.evidence.total / 25));
  assert.equal(lastPage.report.evidence.rows.length, lastPage.report.evidence.total - 25 * (lastPage.report.evidence.page - 1));
  assert.ok(lastPage.report.evidence.rows.every(row =>
    !firstPage.report.evidence.rows.some(first => first.id === row.id)));
  await db.transaction(async trx => {
    await trx.raw("SET LOCAL ROLE salesmora_web");
    const scoped = await withWorkspaceAuthorization(trx, owner, permissionIds, false,
      (nested, context) => readInvoiceReportWithAuthorityInTransaction(nested, context, reportQuery));
    assert.equal(scoped.report.evidence.total, firstPage.report.evidence.total);
  });
  const clockRollback = new Error("rollback invoice timezone test");
  await assert.rejects(db.transaction(async trx => {
    await trx("workspaces").where({ id: workspaceId }).update({ timezone: "America/New_York" });
    await trx("invoiceIssuances").where(query).update({ issuedAt: new Date("2026-03-08T05:30:00Z") });
    const readDay = (day: string) => withWorkspaceAuthorization(trx, owner, permissionIds, false,
      (nested, context) => readInvoiceReportWithAuthorityInTransaction(nested, context, {
        ...reportQuery, period: { from: day, to: day },
      }));
    assert.equal((await readDay("2026-03-07")).report.evidence.total, 0);
    const dst = await readDay("2026-03-08");
    assert.equal(dst.report.evidence.total, 1);
    assert.equal(dst.report.evidence.rows[0]?.issueDate, "2026-03-08");
    throw clockRollback;
  }), error => error === clockRollback);
  const rollback = new Error("rollback invoice snapshot test");
  await assert.rejects(db.transaction(async trx => {
    await trx("invoiceIssuances").where(query).update({ snapshotHash: "a".repeat(64) });
    await assert.rejects(withWorkspaceAuthorization(trx, owner, permissionIds, false,
      (nested, context) => readInvoiceReportWithAuthorityInTransaction(nested, context, reportQuery)), /snapshot/i);
    throw rollback;
  }), error => error === rollback);
}
