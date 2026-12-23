import { squareInvoiceBlocksManualPayment } from '../integrations/square-checkout-store';
import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  aiInvoiceDraftInputs,
  invoicePaymentMutationResultSchema,
  invoicePaymentMutationSchema,
  invoicePaymentReadQuerySchema,
  invoicePaymentReadSchema,
  type AIInvoiceLookup,
  type AIReadAuthority,
  type AuthorizationContext,
  type InvoicePaymentHistoryEntry,
  type PermissionId,
} from "@salesmora/contracts";
import { authorize, resolveAuthorizedCollectionScope } from "@salesmora/domain";
import {
  AuthorizationAccessError,
  withCurrentWorkspaceMutation,
  withCurrentWorkspaceRead,
  withWorkspaceAuthorization,
  type WorkspaceIdentity,
} from "../authorization/store";
import { InvoiceDraftConflictError, InvoiceDraftValidationError } from "./drafts";
import { verifyInvoiceIssuedSnapshot } from "./issuance";
import { invoiceAssistantWorkspaceAllowed } from "./assistant-workspace";

type IssuanceRow = {
  number: number;
  snapshot: unknown;
  snapshotHash: string;
};
type PaymentEventRow = {
  id: string;
  action: "recorded" | "reversed";
  amountCents: string | number;
  paymentDate: Date | string | null;
  reversesEventId: string | null;
  reason: string | null;
  actorId: string | null;
  activeMemberId: string | null;
  actorName: string | null;
  createdLocalDate: string;
};

export class InvoicePaymentConflictError extends InvoiceDraftConflictError {
  constructor() {
    super();
    this.message = "Invoice payment status changed. Reload before continuing.";
  }
}

export class InvoicePaymentValidationError extends InvoiceDraftValidationError {}

const invoiceResource = (context: AuthorizationContext, invoiceId: string) => ({
  kind: "invoice" as const,
  id: invoiceId,
  workspaceId: context.workspaceId,
});

function requireRead(context: AuthorizationContext, invoiceId: string) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!scope.allowed || scope.scope !== "workspace" || !authorize(context, {
    permission: "invoices.read",
    resource: invoiceResource(context, invoiceId),
  }).allowed) {
    throw new AuthorizationAccessError();
  }
}

function canManagePayments(context: AuthorizationContext, invoiceId: string) {
  return authorize(context, {
    permission: "invoices.paymentRecord",
    resource: invoiceResource(context, invoiceId),
  }).allowed;
}

async function loadIssuance(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
) {
  const row = await trx("invoiceIssuances").where({ workspaceId, invoiceId }).first<IssuanceRow>();
  if (!row) throw new AuthorizationAccessError();
  return {
    row,
    snapshot: verifyInvoiceIssuedSnapshot(row.snapshot, row.number, row.snapshotHash),
  };
}

async function workspaceToday(trx: Knex.Transaction, workspaceId: string) {
  const { rows } = await trx.raw<{ rows: { today: string }[] }>(`
    SELECT to_char(clock_timestamp() AT TIME ZONE "timezone", 'YYYY-MM-DD') AS today
    FROM workspaces WHERE id = ?
  `, [workspaceId]);
  if (!rows[0]?.today) throw new AuthorizationAccessError();
  return rows[0].today;
}

async function paymentEvents(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
) {
  return trx("invoicePaymentEvents as event")
    .join("workspaces as w", "w.id", "event.workspaceId")
    .leftJoin("workspaceMemberships as member", function () {
      this.on("member.workspaceId", "event.workspaceId")
        .andOn("member.userId", "event.actorId");
    })
    .leftJoin("users as actor", "actor.id", "event.actorId")
    .where({ "event.workspaceId": workspaceId, "event.invoiceId": invoiceId })
    .select<PaymentEventRow[]>(
      "event.id",
      "event.action",
      "event.amountCents",
      "event.paymentDate",
      "event.reversesEventId",
      "event.reason",
      "event.actorId",
      "member.userId as activeMemberId",
      "actor.name as actorName",
      trx.raw(`to_char("event"."createdAt" AT TIME ZONE "w"."timezone", 'YYYY-MM-DD') AS "createdLocalDate"`),
    )
    .orderBy("event.createdAt", "desc")
    .orderBy("event.id", "desc");
}

function checkedAmount(value: string | number) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 100_000_000_000) {
    throw new Error("Stored invoice payment amount is invalid.");
  }
  return amount;
}

function dateOnly(value: Date | string | null) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string") return value.slice(0, 10);
  throw new Error("Stored invoice payment date is invalid.");
}

function historyFor(
  rows: PaymentEventRow[],
  totalCents: number,
): { history: InvoicePaymentHistoryEntry[]; currentPayment: PaymentEventRow | null } {
  const recordedAmounts = new Map<string, number>();
  const reversedIds = new Set<string>();

  for (const row of rows) {
    const amount = checkedAmount(row.amountCents);
    if (row.action === "recorded") {
      if (row.reversesEventId !== null || row.reason !== null || amount !== totalCents || !row.paymentDate) {
        throw new Error("Stored invoice payment history is invalid.");
      }
      recordedAmounts.set(row.id, amount);
    } else {
      if (!row.reversesEventId || !row.reason?.trim() || row.paymentDate !== null) {
        throw new Error("Stored invoice payment history is invalid.");
      }
      reversedIds.add(row.reversesEventId);
    }
  }

  for (const row of rows) {
    if (row.action === "reversed" &&
        recordedAmounts.get(row.reversesEventId ?? "") !== checkedAmount(row.amountCents)) {
      throw new Error("Stored invoice reversal history is invalid.");
    }
  }

  const activePayments = rows.filter(row =>
    row.action === "recorded" && !reversedIds.has(row.id),
  );
  if (activePayments.length > 1) {
    throw new Error("More than one active payment exists for an invoice.");
  }
  const history = rows.map(row => {
    const base = {
      id: row.id,
      action: row.action,
      amountCents: checkedAmount(row.amountCents),
      date: row.action === "recorded" ? dateOnly(row.paymentDate) : row.createdLocalDate,
      actor: row.activeMemberId ? row.actorName?.trim() || "Former member" : "Former member",
    };
    if (row.action === "reversed") {
      if (!row.reason) throw new Error("Stored invoice reversal reason is missing.");
      return { ...base, action: "reversed" as const, reason: row.reason };
    }
    return { ...base, action: "recorded" as const };
  });
  return { history, currentPayment: activePayments[0] ?? null };
}

export function activeInvoicePaymentsQuery(trx: Knex.Transaction) {
  return trx("invoicePaymentEvents as payment")
    .where("payment.action", "recorded")
    .whereNotExists(
      trx("invoicePaymentEvents as reversal").select(trx.raw("1"))
        .where("reversal.action", "reversed")
        .whereRaw(`reversal."workspaceId" = payment."workspaceId"
          AND reversal."invoiceId" = payment."invoiceId"
          AND reversal."reversesEventId" = payment.id`),
    );
}

export async function currentInvoicePayment(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
  totalCents: number,
) {
  const rows = await paymentEvents(trx, workspaceId, invoiceId);
  if (totalCents === 0 && rows.length) {
    throw new Error("Zero-total invoices cannot have payment events.");
  }
  return historyFor(rows, totalCents).currentPayment;
}

async function readPaymentState(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
  totalCents: number,
  dueDate: string,
) {
  const rows = await paymentEvents(trx, workspaceId, invoiceId);
  const { history, currentPayment } = historyFor(rows, totalCents);
  if (totalCents === 0 && rows.length) {
    throw new Error("Zero-total invoices cannot have payment events.");
  }
  const voided = await trx("invoiceVoids").where({ workspaceId, invoiceId }).first("id");
  if (voided && currentPayment) throw new Error("A void invoice cannot have an active payment.");
  const today = await workspaceToday(trx, workspaceId);
  const status = voided ? "void" : totalCents === 0
    ? "noPaymentRequired"
    : currentPayment
      ? "paid"
      : dueDate < today
        ? "overdue"
        : "unpaid";
  return { history, currentPayment, today, status };
}

export async function lookupAIInvoice(
  db: Knex,
  authority: AIReadAuthority,
  enabled: readonly PermissionId[],
  { invoiceNumber }: AIInvoiceLookup,
) {
  return (await aiIssuedInvoice(db, authority, enabled, invoiceNumber)).summary;
}

export async function readAIIssuedInvoice(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { invoiceNumber } = aiInvoiceDraftInputs.get_issued_invoice.parse(raw);
  if (authority.grants['invoices.issued.detail'] !== 'workspace') throw new AuthorizationAccessError();
  const { summary, snapshot } = await aiIssuedInvoice(db, authority, enabled, invoiceNumber);
  const { name, recipientName, recipientEmail, serviceAddress, issueDate, scope, items, message, paymentTerms, termsNote } = snapshot.content;
  return { ...summary, name, recipientName, recipientEmail, serviceAddress, issueDate, scope, items, message, paymentTerms, termsNote };
}

function aiIssuedInvoice(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], invoiceNumber: string) {
  if (authority.grants['invoices.read'] !== 'workspace') throw new AuthorizationAccessError();
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const scope = resolveAuthorizedCollectionScope(context, 'invoices.read');
    if (!scope.allowed || scope.scope !== 'workspace' || !await invoiceAssistantWorkspaceAllowed(trx, context))
      throw new AuthorizationAccessError();
    const row = await trx('invoiceIssuances')
      .where({ workspaceId: context.workspaceId, number: Number(invoiceNumber.slice(4)) })
      .first<IssuanceRow & { invoiceId: string }>('invoiceId', 'number', 'snapshot', 'snapshotHash');
    if (!row) throw new AuthorizationAccessError();
    requireRead(context, row.invoiceId);
    const snapshot = verifyInvoiceIssuedSnapshot(row.snapshot, row.number, row.snapshotHash);
    const { number, dueDate } = snapshot.content;
    const { totalCents } = snapshot.amounts;
    const { status } = await readPaymentState(trx, context.workspaceId, row.invoiceId, totalCents, dueDate);
    const summary = {
      id: row.invoiceId,
      number,
      status,
      currency: 'USD' as const,
      totalCents,
      outstandingCents: status === 'void' ? null : status === 'unpaid' || status === 'overdue' ? totalCents : 0,
      dueDate,
    };
    return { summary, snapshot };
  });
}

export async function readInvoicePayment(
  db: Knex,
  identity: WorkspaceIdentity,
  enabled: readonly PermissionId[],
  raw: unknown,
) {
  const input = invoicePaymentReadQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, (trx, context) =>
    readInvoicePaymentInTransaction(trx, context, input.invoiceId));
}

export async function readInvoicePaymentInTransaction(
  trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string,
) {
  requireRead(context, invoiceId);
  const { row, snapshot } = await loadIssuance(
    trx,
    context.workspaceId,
    invoiceId,
  );
  const totalCents = snapshot.amounts.totalCents;
  const { history, currentPayment, today, status } = await readPaymentState(
    trx, context.workspaceId, invoiceId, totalCents, snapshot.content.dueDate,
  );
  return invoicePaymentReadSchema.parse({
    workspaceId: context.workspaceId,
    invoiceId,
    snapshotHash: row.snapshotHash,
    status,
    invoiceNumber: snapshot.content.number,
    customerName: snapshot.content.recipientName,
    issueDate: snapshot.content.issueDate,
    dueDate: snapshot.content.dueDate,
    totalCents,
    defaultPaymentDate: today,
    currentPaymentId: currentPayment?.id ?? null,
    paymentDate: currentPayment ? dateOnly(currentPayment.paymentDate) : null,
    recordedBy: currentPayment
      ? currentPayment.activeMemberId
        ? currentPayment.actorName?.trim() || "Former member"
        : "Former member"
      : null,
    history,
    canManagePayments: status !== 'void' && canManagePayments(context, invoiceId) &&
      !await squareInvoiceBlocksManualPayment(trx, context.workspaceId, invoiceId),
  });
}

export async function mutateInvoicePayment(
  db: Knex,
  identity: WorkspaceIdentity,
  enabled: readonly PermissionId[],
  raw: unknown,
) {
  const input = invoicePaymentMutationSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireRead(context, input.invoiceId);
    if (!canManagePayments(context, input.invoiceId)) throw new AuthorizationAccessError();
    const { row, snapshot } = await loadIssuance(
      trx,
      context.workspaceId,
      input.invoiceId,
    );
    if (await trx("invoiceVoids").where({
      workspaceId: context.workspaceId, invoiceId: input.invoiceId,
    }).first("id")) {
      throw new InvoicePaymentConflictError();
    }
    if (row.snapshotHash !== input.expectedSnapshotHash ||
        await squareInvoiceBlocksManualPayment(trx, context.workspaceId, input.invoiceId)) {
      throw new InvoicePaymentConflictError();
    }
    const amountCents = snapshot.amounts.totalCents;
    if (amountCents === 0) {
      throw new InvoicePaymentValidationError("Zero-total invoices cannot be recorded as paid.");
    }

    const rows = await paymentEvents(trx, context.workspaceId, input.invoiceId);
    const { currentPayment } = historyFor(rows, amountCents);
    const eventId = randomUUID();
    let action: "recorded" | "reversed";
    if (input.action === "record") {
      if (currentPayment) throw new InvoicePaymentConflictError();
      action = "recorded";
      await trx("invoicePaymentEvents").insert({
        id: eventId,
        workspaceId: context.workspaceId,
        invoiceId: input.invoiceId,
        action,
        amountCents,
        paymentDate: input.paymentDate,
        actorId: context.userId,
      });
    } else {
      if (!currentPayment || currentPayment.id !== input.expectedPaymentId) {
        throw new InvoicePaymentConflictError();
      }
      action = "reversed";
      await trx("invoicePaymentEvents").insert({
        id: eventId,
        workspaceId: context.workspaceId,
        invoiceId: input.invoiceId,
        action,
        amountCents: checkedAmount(currentPayment.amountCents),
        reversesEventId: currentPayment.id,
        reason: input.reason,
        actorId: context.userId,
      });
    }
    return invoicePaymentMutationResultSchema.parse({
      action,
      invoiceId: input.invoiceId,
      eventId,
    });
  });
}
