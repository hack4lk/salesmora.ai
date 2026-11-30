import type { Knex } from "knex";
import { randomUUID } from "node:crypto";
import {
  invoiceCustomerResponseSchema,
  invoiceIssuanceReviewQuerySchema,
  invoiceStaffDecisionRequestSchema,
  invoiceStaffDecisionReviewSchema,
  type AuthorizationContext,
  type InvoiceCustomerDecisionRequest,
  type InvoiceCustomerResponse,
  type PermissionId,
} from "@salesmora/contracts";
import { authorize, resolveAuthorizedCollectionScope } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from "../authorization/store";
import { InvoiceDraftConflictError, InvoiceDraftValidationError } from "./drafts";
import { verifyInvoiceIssuedSnapshot } from "./issuance";

export type InvoiceCustomerResponseRow = {
  id: string;
  workspaceId: string;
  invoiceId: string;
  linkId: string | null;
  source: "customer" | "staff";
  actorId: string | null;
  actorName: string | null;
  snapshotHash: string;
  decision: "accepted" | "declined";
  reason: string;
  respondedAt: Date;
};

type Provenance =
  | { source: "customer"; linkId: string; actorId: null; actorName: null }
  | { source: "staff"; linkId: null; actorId: string; actorName: string };

/** Callers hold the exclusive workspace lock and verify the current issued snapshot. */
export async function recordInvoiceResponseInTransaction(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
  snapshotHash: string,
  input: InvoiceCustomerDecisionRequest,
  provenance: Provenance,
  respondedAt?: Date,
) {
  if (input.expectedSnapshotHash !== snapshotHash) throw new InvoiceDraftConflictError();
  const previous = await trx<InvoiceCustomerResponseRow>("invoiceCustomerResponses").where({ workspaceId, invoiceId }).first();
  if (previous) {
    const response = invoiceCustomerResponseProjection(previous, snapshotHash);
    if (response.status !== input.decision || response.reason !== input.reason ||
        previous.source !== provenance.source || previous.actorId !== provenance.actorId) throw new InvoiceDraftConflictError();
    return response;
  }
  const [row] = await trx<InvoiceCustomerResponseRow>("invoiceCustomerResponses").insert({
    id: randomUUID(), workspaceId, invoiceId, snapshotHash, decision: input.decision, reason: input.reason,
    ...provenance, ...(respondedAt ? { respondedAt } : {}),
  }).returning("*");
  return invoiceCustomerResponseProjection(row, snapshotHash);
}

function requireRead(context: AuthorizationContext, invoiceId: string) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!scope.allowed || scope.scope !== "workspace" || !authorize(context, {
    permission: "invoices.read", resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed) throw new AuthorizationAccessError();
}

async function responseReview(trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string) {
  requireRead(context, invoiceId);
  const issuance = await trx("invoiceIssuances").where({ workspaceId: context.workspaceId, invoiceId })
    .first<{ number: number; snapshot: unknown; snapshotHash: string }>("number", "snapshot", "snapshotHash");
  if (!issuance) throw new AuthorizationAccessError();
  verifyInvoiceIssuedSnapshot(issuance.snapshot, issuance.number, issuance.snapshotHash);
  const voided = await trx("invoiceVoids").where({ workspaceId: context.workspaceId, invoiceId }).first("id");
  const row = await trx<InvoiceCustomerResponseRow>("invoiceCustomerResponses").where({ workspaceId: context.workspaceId, invoiceId }).first();
  const customerResponse = invoiceCustomerResponseProjection(row, issuance.snapshotHash);
  return invoiceStaffDecisionReviewSchema.parse({
    invoiceId, snapshotHash: issuance.snapshotHash, customerResponse,
    canRecordResponse: !voided && customerResponse.status === "awaiting" && authorize(context, {
      permission: "invoices.decide", resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
    }).allowed,
    recordedBy: !row ? null : { source: row.source, name: row.actorName },
  });
}

export async function readInvoiceCustomerDecision(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false,
    (trx, context) => responseReview(trx, context, input.invoiceId));
}

export async function recordInvoiceCustomerDecision(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = invoiceStaffDecisionRequestSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const review = await responseReview(trx, context, input.invoiceId);
    if (!authorize(context, {
      permission: "invoices.decide", resource: { kind: "invoice", id: input.invoiceId, workspaceId: context.workspaceId },
    }).allowed) throw new AuthorizationAccessError();
    if (await trx("invoiceVoids").where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId }).first("id")) {
      throw new InvoiceDraftValidationError("A void invoice cannot receive a customer response.");
    }
    const actor = await trx("users").where({ id: context.userId }).first<{ name: string }>("name");
    if (!actor?.name.trim() || actor.name.length > 200) throw new InvoiceDraftValidationError("The recording staff identity is unavailable.");
    await recordInvoiceResponseInTransaction(trx, context.workspaceId, input.invoiceId, review.snapshotHash, input,
      { source: "staff", linkId: null, actorId: context.userId, actorName: actor.name });
    return responseReview(trx, context, input.invoiceId);
  });
}

export function invoiceCustomerResponseProjection(
  row: InvoiceCustomerResponseRow | undefined,
  snapshotHash: string,
): InvoiceCustomerResponse {
  if (!row) return { status: "awaiting", respondedAt: null, reason: "" };
  if (row.snapshotHash !== snapshotHash) {
    throw new Error("The customer response does not match the issued invoice.");
  }
  return invoiceCustomerResponseSchema.parse({
    status: row.decision, reason: row.reason, respondedAt: row.respondedAt.toISOString(),
  });
}

export async function currentInvoiceCustomerResponse(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
  snapshotHash: string,
) {
  const row = await trx<InvoiceCustomerResponseRow>("invoiceCustomerResponses")
    .where({ workspaceId, invoiceId }).first();
  return invoiceCustomerResponseProjection(row, snapshotHash);
}
