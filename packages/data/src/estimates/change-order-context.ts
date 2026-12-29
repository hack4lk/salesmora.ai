import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  estimateChangeOrderAgreedItemSchema,
  estimateChangeOrderBasisSchema,
  estimateChangeOrderDocumentSchema,
  estimateChangeOrderDraftSchema,
  estimateIdSchema,
  type AuthorizationContext,
  type EstimateChangeOrderBasis,
  type EstimateChangeOrderDraft,
} from "@salesmora/contracts";
import { initialEstimateChangeOrderAgreement } from "@salesmora/domain";
import { z } from "zod";
import { AuthorizationAccessError } from "../authorization/store";
import { loadEstimateLifecycleContext, readDocumentParentInTransaction } from "./drafts";
import { estimateParentId } from "./parent-context";
import { verifiedEstimateFrozenSnapshot } from "./sharing-paper";

export class EstimateChangeOrderConflictError extends Error {
  constructor(message = "The estimate agreement or change order changed. Reload and review it again.") {
    super(message);
  }
}

export class EstimateChangeOrderValidationError extends Error {}

export type ChangeOrderStatus = "draft" | "sent" | "published" | "accepted" | "declined" | "expired" | "withdrawn";
type DraftOperation = "create" | "update" | "send" | "publish";
type ChangeOrderOperation = DraftOperation | "record-decision" | "correct-decision";

export type ChangeOrderRow = {
  id: string;
  workspaceId: string;
  estimateId: string;
  estimateSnapshotId: string;
  customerId: string | null;
  sequence: number;
  version: number;
  status: ChangeOrderStatus;
  draft: unknown;
  updatedAt: Date;
};

type OperationReceipt = {
  workspaceId: string;
  submissionId: string;
  actorId: string | null;
  operation: ChangeOrderOperation;
  orderId: string;
  orderVersion: number;
  requestHash: string;
};

export type EstimateChangeOrderReceipt = {
  orderId: string;
  version: number;
  number: string;
  status: "draft" | "sent" | "published";
};

export const changeOrderSnapshotSchema = z.object({
  basis: estimateChangeOrderBasisSchema,
  document: estimateChangeOrderDocumentSchema,
  agreedItems: z.array(estimateChangeOrderAgreedItemSchema).max(100),
  depositReview: z.object({
    quotedDepositCents: z.number().int().nonnegative(),
    differenceCents: z.number().int().positive(),
  }).strict().nullable(),
}).strict();

type StoredChangeOrderSnapshot = {
  content: unknown;
  contentHash: string;
  orderVersion: number;
};

export function changeOrderFingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export function changeOrderNumber(sequence: number) {
  return `CO-${String(sequence).padStart(2, "0")}`;
}

export function sameChangeOrderBasis(left: EstimateChangeOrderBasis, right: EstimateChangeOrderBasis) {
  return left.estimateId === right.estimateId && left.estimateSnapshotId === right.estimateSnapshotId
    && left.estimateRevision === right.estimateRevision && left.agreementVersion === right.agreementVersion;
}

export function verifiedChangeOrderSnapshot(row: StoredChangeOrderSnapshot | undefined) {
  const parsed = changeOrderSnapshotSchema.safeParse(row?.content);
  return parsed.success && changeOrderFingerprint(parsed.data) === row?.contentHash ? parsed.data : null;
}

export function pendingChangeOrderDecision(status: ChangeOrderStatus) {
  return status === "sent" || status === "published";
}

export async function readOrderSnapshot(
  trx: Knex.Transaction, workspaceId: string, order: Pick<ChangeOrderRow, "id" | "estimateId" | "estimateSnapshotId" | "sequence" | "status" | "version">,
) {
  const frozen = await trx("estimate_change_order_snapshots").where({ workspaceId, orderId: order.id })
    .first<StoredChangeOrderSnapshot>("content", "contentHash", "orderVersion");
  return boundOrderSnapshot(order, frozen);
}

export function boundOrderSnapshot(
  order: Pick<ChangeOrderRow, "id" | "estimateId" | "estimateSnapshotId" | "sequence" | "status" | "version">,
  frozen: StoredChangeOrderSnapshot | undefined,
) {
  const snapshot = verifiedChangeOrderSnapshot(frozen);
  if (!frozen || !snapshot || snapshot.basis.estimateId !== order.estimateId ||
      snapshot.basis.estimateSnapshotId !== order.estimateSnapshotId || snapshot.document.number !== changeOrderNumber(order.sequence) ||
      (pendingChangeOrderDecision(order.status) ? frozen.orderVersion !== order.version : frozen.orderVersion >= order.version)) return null;
  return { snapshot, hash: frozen.contentHash, version: frozen.orderVersion };
}

export function readChangeOrderLinkExpiry(trx: Knex.Transaction, workspaceId: string, orderId: string) {
  return trx("estimate_change_order_links").where({ workspaceId, orderId })
    .select(trx.raw('("expiresAt" <= clock_timestamp()) AS expired')).first<{ expired: boolean | null }>();
}

export async function loadChangeOrderContext(trx: Knex.Transaction, context: AuthorizationContext, estimateId: string, lock = false) {
  const source = await loadEstimateLifecycleContext(trx, context, estimateId, lock);
  if (source.status !== "accepted") throw new AuthorizationAccessError();
  const { row } = source;
  const { parent, active } = await readDocumentParentInTransaction(trx, context, row.parentType, estimateParentId(row));
  const scope = { workspaceId: context.workspaceId, estimateId };
  const frozen = await trx("estimate_snapshots").where(scope)
    .first<{ id: string; content: unknown; contentHash: string }>();
  const snapshot = frozen && verifiedEstimateFrozenSnapshot(frozen.content, frozen.contentHash);
  const accepted = await trx("estimate_decisions").where(scope).orderBy("estimateVersion", "desc")
    .first<{ outcome: string; snapshotId: string; snapshotTotalCents: string; estimateVersion: number }>();
  if (!frozen || !snapshot || snapshot.content.revision !== row.revision ||
      snapshot.content.number !== `EST-${String(row.estimateNumber).padStart(4, "0")}` ||
      accepted?.outcome !== "accepted" || accepted.snapshotId !== frozen.id || accepted.estimateVersion > row.version ||
      Number(accepted.snapshotTotalCents) !== snapshot.amounts.totalCents || row.acceptedTotalCents === null ||
      Number(row.acceptedTotalCents) !== snapshot.amounts.totalCents) {
    throw new EstimateChangeOrderValidationError("The accepted estimate snapshot could not be verified.");
  }

  const initial = initialEstimateChangeOrderAgreement(estimateId, frozen.id, snapshot);
  const latest = await trx("estimate_change_orders as co")
    .leftJoin("estimate_change_order_snapshots as frozen", function () {
      this.on("frozen.workspaceId", "co.workspaceId").andOn("frozen.orderId", "co.id");
    })
    .where({ "co.workspaceId": scope.workspaceId, "co.estimateId": estimateId, "co.status": "accepted" })
    .leftJoin("estimate_change_order_decisions as decision", function () {
      this.on("decision.workspaceId", "co.workspaceId").andOn("decision.orderId", "co.id").andOn("decision.orderVersion", "co.version");
    })
    .orderBy("co.sequence", "desc")
    .first<StoredChangeOrderSnapshot & { outcome: string | null; sequence: number; version: number }>(
      "frozen.content", "frozen.contentHash", "frozen.orderVersion", "decision.outcome", "co.sequence", "co.version");
  const last = verifiedChangeOrderSnapshot(latest);
  if (latest && (!last || latest.outcome !== "accepted" || latest.version <= latest.orderVersion ||
      last.document.number !== changeOrderNumber(latest.sequence) ||
      last.basis.estimateId !== estimateId || last.basis.estimateSnapshotId !== frozen.id ||
      last.basis.estimateRevision !== row.revision || last.document.originalTotalCents !== snapshot.amounts.totalCents)) {
    throw new EstimateChangeOrderValidationError("The agreed change orders could not be verified.");
  }
  const agreement = last ? {
    ...initial,
    basis: { ...last.basis, agreementVersion: last.basis.agreementVersion + 1 },
    items: last.agreedItems,
    agreedTotalCents: last.document.after.totalCents,
  } : initial;
  return { ...source, snapshot, sourceSnapshotHash: frozen.contentHash, agreement, active: active && !row.archivedAt,
    customerId: parent.customer?.id ?? null };
}

export type ChangeOrderContext = Awaited<ReturnType<typeof loadChangeOrderContext>>;

export async function changeOrderEditorSource(trx: Knex.Transaction, source: ChangeOrderContext) {
  const { agreement, snapshot, row, today } = source;
  const addedIds = agreement.items.filter(item => estimateIdSchema.safeParse(item.id).success).map(item => item.id);
  const added = addedIds.length ? await trx("estimate_change_order_line_ids as line")
    .join("estimate_change_orders as co", "co.id", "line.orderId")
    .where({ "line.workspaceId": row.workspaceId, "line.estimateId": row.id, "co.status": "accepted" })
    .whereIn("line.id", addedIds).select<{ id: string; sequence: number }[]>("line.id", "co.sequence") : [];
  return { agreement, estimateNumber: snapshot.content.number, customerName: snapshot.content.recipientName, today,
    sourceOrderNumbers: Object.fromEntries(added.map(line => [line.id, changeOrderNumber(line.sequence)])) };
}

export async function readChangeOrderRow(trx: Knex.Transaction, workspaceId: string, estimateId: string, orderId: string) {
  const row = await trx<ChangeOrderRow>("estimate_change_orders").where({ workspaceId, estimateId, id: orderId }).first();
  if (!row) throw new AuthorizationAccessError();
  return row;
}

export function validateChangeOrderDraftContext(
  context: ChangeOrderContext, draft: EstimateChangeOrderDraft, order?: ChangeOrderRow,
) {
  if (!context.active) throw new EstimateChangeOrderValidationError("The estimate and its related record must be active.");
  if (!sameChangeOrderBasis(context.agreement.basis, draft.basis) ||
      (order && (order.estimateSnapshotId !== draft.basis.estimateSnapshotId || order.customerId !== context.customerId))) {
    throw new EstimateChangeOrderConflictError();
  }
}

export function changeOrderDraft(row: ChangeOrderRow) {
  const draft = estimateChangeOrderDraftSchema.safeParse(row.draft);
  if (!draft.success || draft.data.basis.estimateId !== row.estimateId || draft.data.basis.estimateSnapshotId !== row.estimateSnapshotId) {
    throw new EstimateChangeOrderValidationError("The saved change order draft is unavailable.");
  }
  return draft.data;
}

export async function findChangeOrderOperation(
  trx: Knex.Transaction, context: AuthorizationContext, estimateId: string, submissionId: string,
  operation: ChangeOrderOperation, requestHash: string, orderId?: string,
) {
  const saved = await trx<OperationReceipt>("estimate_change_order_receipts")
    .where({ workspaceId: context.workspaceId, submissionId }).first();
  if (!saved) return null;
  if (saved.actorId !== context.userId || saved.operation !== operation || saved.requestHash !== requestHash ||
      (orderId && saved.orderId !== orderId)) {
    throw new EstimateChangeOrderConflictError("This confirmation was already used for a different request.");
  }
  const row = await readChangeOrderRow(trx, context.workspaceId, estimateId, saved.orderId);
  return { saved, row };
}

export async function changeOrderOperationReceipt(
  trx: Knex.Transaction, context: AuthorizationContext, estimateId: string, submissionId: string,
  operation: DraftOperation, requestHash: string, orderId?: string,
): Promise<EstimateChangeOrderReceipt | null> {
  const prior = await findChangeOrderOperation(trx, context, estimateId, submissionId, operation, requestHash, orderId);
  if (!prior) return null;
  return {
    orderId: prior.row.id, number: changeOrderNumber(prior.row.sequence), version: prior.saved.orderVersion,
    status: operation === "send" ? "sent" : operation === "publish" ? "published" : "draft",
  };
}

export async function recordChangeOrderOperation(
  trx: Knex.Transaction, context: AuthorizationContext, orderId: string, orderVersion: number,
  submissionId: string, operation: ChangeOrderOperation, requestHash: string,
) {
  await trx("estimate_change_order_receipts").insert({
    workspaceId: context.workspaceId, actorId: context.userId, orderId, orderVersion, submissionId, operation, requestHash,
  });
  const type = { create: "created", update: "updated", send: "sent", publish: "published",
    "record-decision": "decision-recorded", "correct-decision": "decision-corrected" }[operation];
  await appendChangeOrderActivity(trx, context.workspaceId, orderId, orderVersion, type, context.userId);
}

export async function appendChangeOrderActivity(
  trx: Knex.Transaction, workspaceId: string, orderId: string, orderVersion: number, type: string, actorId: string | null,
) {
  await trx("estimate_change_order_activity").insert({ id: randomUUID(), workspaceId, orderId, orderVersion, type, actorId });
}

/** Expiry is effective at read time. A new draft settles an expired proposal under the same estimate lock. */
export async function openChangeOrder(trx: Knex.Transaction, workspaceId: string, estimateId: string, settleExpired = false) {
  const open = await trx<ChangeOrderRow>("estimate_change_orders").where({ workspaceId, estimateId })
    .whereIn("status", ["draft", "sent", "published"]).first();
  if (!open || open.status === "draft") return open;
  const link = await readChangeOrderLinkExpiry(trx, workspaceId, open.id);
  if (!link || !link.expired) return open;
  if (settleExpired) {
    const version = open.version + 1;
    await trx("estimate_change_orders").where({ workspaceId, id: open.id }).update({ status: "expired", version, updatedAt: trx.fn.now() });
    await cancelQueuedChangeOrderDelivery(trx, workspaceId, open.id);
    await appendChangeOrderActivity(trx, workspaceId, open.id, version, "expired", null);
  }
  return undefined;
}

export async function cancelQueuedChangeOrderDelivery(trx: Knex.Transaction, workspaceId: string, orderId: string) {
  await trx("estimate_change_order_deliveries").where({ workspaceId, orderId, status: "queued" }).update({ status: "cancelled" });
}
