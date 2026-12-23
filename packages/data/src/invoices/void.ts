import { squareInvoiceMayBePayable } from '../integrations/square-checkout-store';
import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  invoiceVoidCommandSchema, invoiceVoidQuerySchema, invoiceVoidReadSchema, invoiceVoidResultSchema,
  type AuthorizationContext, type PermissionId,
} from "@salesmora/contracts";
import { authorize, resolveAuthorizedCollectionScope } from "@salesmora/domain";
import {
  AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity,
} from "../authorization/store";
import { InvoiceDraftConflictError } from "./drafts";
import { verifyInvoiceIssuedSnapshot } from "./issuance";
import { currentInvoicePayment } from "./payments";
import { revokeInvoicePublicLinkInTransaction } from "./public-links";

type IssuanceRow = { number: number; snapshot: unknown; snapshotHash: string };

function requireRead(context: AuthorizationContext, invoiceId: string) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!scope.allowed || scope.scope !== "workspace" || !authorize(context, {
    permission: "invoices.read",
    resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed) throw new AuthorizationAccessError();
}

function mayVoid(context: AuthorizationContext, invoiceId: string) {
  return authorize(context, {
    permission: "invoices.void",
    resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed;
}

async function issuance(trx: Knex.Transaction, workspaceId: string, invoiceId: string) {
  const row = await trx("invoiceIssuances").where({ workspaceId, invoiceId })
    .first<IssuanceRow>("number", "snapshot", "snapshotHash");
  if (!row) throw new AuthorizationAccessError();
  return { row, snapshot: verifyInvoiceIssuedSnapshot(row.snapshot, row.number, row.snapshotHash) };
}

export async function readInvoiceVoid(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceVoidQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, (trx, context) =>
    readInvoiceVoidInTransaction(trx, context, input.invoiceId));
}

export async function readInvoiceVoidInTransaction(
  trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string,
) {
  requireRead(context, invoiceId);
  const { row, snapshot } = await issuance(trx, context.workspaceId, invoiceId);
  const voided = await trx("invoiceVoids").where({ workspaceId: context.workspaceId, invoiceId }).first("id");
  const payment = await currentInvoicePayment(trx, context.workspaceId, invoiceId, snapshot.amounts.totalCents);
  if (voided && payment) throw new Error("A void invoice cannot have an active payment.");
  const clock = await trx("workspaces").where({ id: context.workspaceId })
    .select(trx.raw(`to_char(clock_timestamp() AT TIME ZONE "timezone", 'YYYY-MM-DD') AS today`))
    .first<{ today: string }>();
  if (!clock?.today) throw new AuthorizationAccessError();
  const status = voided ? "void" : snapshot.amounts.totalCents === 0 ? "noPaymentRequired"
    : payment ? "paid" : snapshot.content.dueDate < clock.today ? "overdue" : "unpaid";
  return invoiceVoidReadSchema.parse({
    workspaceId: context.workspaceId, invoiceId, snapshotHash: row.snapshotHash, status, invoiceNumber: snapshot.content.number,
    invoiceName: snapshot.content.name, customerName: snapshot.content.recipientName,
    issueDate: snapshot.content.issueDate, totalCents: snapshot.amounts.totalCents,
    canVoid: mayVoid(context, invoiceId) &&
      !await squareInvoiceMayBePayable(trx, context.workspaceId, invoiceId),
  });
}

export async function voidInvoice(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceVoidCommandSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireRead(context, input.invoiceId);
    if (!mayVoid(context, input.invoiceId)) throw new AuthorizationAccessError();
    const { row, snapshot } = await issuance(trx, context.workspaceId, input.invoiceId);
    if (row.snapshotHash !== input.expectedSnapshotHash ||
        await squareInvoiceMayBePayable(trx, context.workspaceId, input.invoiceId) ||
        await trx("invoiceVoids").where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId }).first("id") ||
        await currentInvoicePayment(trx, context.workspaceId, input.invoiceId, snapshot.amounts.totalCents)) {
      throw new InvoiceDraftConflictError();
    }
    await trx("invoiceVoids").insert({
      id: randomUUID(), workspaceId: context.workspaceId, invoiceId: input.invoiceId,
      reason: input.reason, actorId: context.userId,
    });
    await trx("invoiceDeliveries").where({
      workspaceId: context.workspaceId, invoiceId: input.invoiceId, status: "queued",
    }).update({ status: "failed", failedAt: trx.fn.now(), failureCode: "inactive" });
    await revokeInvoicePublicLinkInTransaction(trx, context.workspaceId, input.invoiceId);
    return invoiceVoidResultSchema.parse({ invoiceId: input.invoiceId, state: "void" });
  });
}
