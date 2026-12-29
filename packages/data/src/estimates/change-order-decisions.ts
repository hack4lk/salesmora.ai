import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  estimateChangeOrderDecisionReviewSchema, estimateIdSchema, estimateRecordedDecisionSchema, recordEstimateChangeOrderDecisionSchema,
  type AuthorizationContext, type EstimateRecordedDecision, type PermissionId,
} from "@salesmora/contracts";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead, type WorkspaceIdentity } from "../authorization/store";
import {
  cancelQueuedChangeOrderDelivery, changeOrderFingerprint, changeOrderNumber, EstimateChangeOrderConflictError,
  EstimateChangeOrderValidationError, findChangeOrderOperation, loadChangeOrderContext, pendingChangeOrderDecision,
  readChangeOrderLinkExpiry, readChangeOrderRow, readOrderSnapshot, recordChangeOrderOperation, sameChangeOrderBasis,
  type ChangeOrderContext, type ChangeOrderRow,
} from "./change-order-context";

type DecisionRow = EstimateRecordedDecision & {
  id: string;
  orderVersion: number;
  previousDecisionId: string | null;
  reason: string | null;
};

function orderDecisions(trx: Knex.Transaction, workspaceId: string, orderId: string) {
  return trx("estimate_change_order_decisions").where({ workspaceId, orderId })
    .select<DecisionRow[]>("id", "orderVersion", "previousDecisionId", "outcome", "channel", "note", "reason",
      trx.raw(`to_char("decisionDate", 'YYYY-MM-DD') AS "decisionDate"`));
}

function projectDecision(row: DecisionRow) {
  return { id: row.id, ...estimateRecordedDecisionSchema.parse({
    outcome: row.outcome, decisionDate: row.decisionDate, channel: row.channel, note: row.note,
  }) };
}

function decisionEvent(row: DecisionRow) {
  const decision = projectDecision(row);
  return row.reason
    ? { kind: "corrected" as const, id: row.id, decision, reason: row.reason }
    : { kind: "recorded" as const, id: row.id, decision };
}

async function decisionContext(
  trx: Knex.Transaction, context: AuthorizationContext, estimateId: string, orderId: string, lock = false,
) {
  const source = await loadChangeOrderContext(trx, context, estimateId, lock);
  const order = await readChangeOrderRow(trx, context.workspaceId, estimateId, orderId);
  return sharedDecisionContext(trx, source, order);
}

async function sharedDecisionContext(trx: Knex.Transaction, source: ChangeOrderContext, order: ChangeOrderRow) {
  const { workspaceId, id: orderId } = order;
  if (order.customerId !== source.customerId) throw new AuthorizationAccessError();
  const frozen = await readOrderSnapshot(trx, workspaceId, order);
  const link = await readChangeOrderLinkExpiry(trx, workspaceId, orderId);
  if (!frozen || !link || frozen.snapshot.basis.estimateRevision !== source.row.revision) {
    throw new EstimateChangeOrderValidationError("The shared change order is unavailable.");
  }
  const current = await orderDecisions(trx, workspaceId, orderId).orderBy("orderVersion", "desc").first<DecisionRow>();
  const decided = order.status === "accepted" || order.status === "declined";
  if (decided ? (!current || current.outcome !== order.status || current.orderVersion !== order.version ||
      current.orderVersion <= frozen.version) : !!current) {
    throw new EstimateChangeOrderValidationError("The saved decision does not match this change order.");
  }
  const awaitingDecision = pendingChangeOrderDecision(order.status) && !link.expired;
  const currentBasis = sameChangeOrderBasis(source.agreement.basis, frozen.snapshot.basis) &&
    source.agreement.agreedTotalCents === frozen.snapshot.document.before.totalCents &&
    source.agreement.originalTotalCents === frozen.snapshot.document.originalTotalCents;
  return { source, order, frozen, current, awaitingDecision, currentBasis, expired: !!link.expired };
}

export async function readEstimateChangeOrderDecisionReview(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], estimateId: string, orderId: string,
) {
  estimateIdSchema.parse(estimateId);
  estimateIdSchema.parse(orderId);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) =>
    (await decisionReview(trx, await decisionContext(trx, context, estimateId, orderId))).review);
}

/** The staff caller has already scoped the source and order in the current workspace transaction. */
export async function readSharedChangeOrderDecision(trx: Knex.Transaction, source: ChangeOrderContext, order: ChangeOrderRow) {
  return decisionReview(trx, await sharedDecisionContext(trx, source, order));
}

async function decisionReview(trx: Knex.Transaction, context: Awaited<ReturnType<typeof sharedDecisionContext>>) {
  const { source, order, frozen, current, awaitingDecision, currentBasis, expired } = context;
  const { document, depositReview } = frozen.snapshot;
  const { originalTotalCents, agreedTotalCents, basis } = source.agreement;
  const review = estimateChangeOrderDecisionReviewSchema.parse({
    order: {
      id: order.id, version: order.version, number: document.number, title: document.title, estimateNumber: document.estimateNumber,
      recipient: document.recipientName, agreedBeforeCents: document.before.totalCents,
      proposedDeltaCents: document.deltaCents, proposedTotalCents: document.after.totalCents,
      status: pendingChangeOrderDecision(order.status) && expired ? "expired" as const : order.status,
    },
    snapshotHash: frozen.hash, today: source.today, timezone: source.timezone,
    canDecide: source.active && source.canDecide && awaitingDecision && currentBasis,
    canCorrectDecision: source.active && source.canCorrectDecision && !!current,
    decision: current ? projectDecision(current) : null,
    agreement: { originalTotalCents, agreedTotalCents, acceptedDeltaCents: agreedTotalCents - originalTotalCents,
      version: basis.agreementVersion },
    depositReview: order.status === "accepted" || awaitingDecision ? depositReview : null,
    needsBillingReview: order.status === "accepted" && !!depositReview,
    history: await changeOrderHistoryPage(trx, order.workspaceId, order.id, frozen.version),
  });
  return { review, document, linkExpired: expired };
}

async function changeOrderHistoryPage(
  trx: Knex.Transaction, workspaceId: string, orderId: string, sharedVersion: number, beforeVersion?: number,
) {
  const query = orderDecisions(trx, workspaceId, orderId).orderBy("orderVersion", "desc").limit(26);
  if (beforeVersion !== undefined) query.where("orderVersion", "<", beforeVersion);
  const rows = await query;
  const page = rows.slice(0, 25);
  const nextCursor = rows.length > page.length ? page.at(-1)?.orderVersion ?? null : null;
  const events = page.map(decisionEvent);
  return {
    events: nextCursor === null && (beforeVersion === undefined || beforeVersion > sharedVersion)
      ? [...events, { kind: "shared" as const, id: orderId }] : events,
    nextCursor,
  };
}

export async function readEstimateChangeOrderDecisionHistory(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], estimateId: string, orderId: string, beforeVersion?: number,
) {
  estimateIdSchema.parse(estimateId);
  estimateIdSchema.parse(orderId);
  if (beforeVersion !== undefined && (!Number.isInteger(beforeVersion) || beforeVersion < 1 || beforeVersion > 2_147_483_647)) {
    throw new EstimateChangeOrderValidationError("The change order history cursor is invalid.");
  }
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const { frozen } = await decisionContext(trx, context, estimateId, orderId);
    return changeOrderHistoryPage(trx, context.workspaceId, orderId, frozen.version, beforeVersion);
  });
}

function decisionReceipt(order: ChangeOrderRow, row: DecisionRow) {
  return { orderId: order.id, number: changeOrderNumber(order.sequence), version: row.orderVersion, decision: projectDecision(row) };
}

export async function recordEstimateChangeOrderDecision(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
) {
  const input = recordEstimateChangeOrderDecisionSchema.parse(raw);
  const { workspaceId, estimateId, orderId, submissionId, expectedVersion, snapshotHash } = input;
  if (workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const { source, order, frozen, current, awaitingDecision, currentBasis } = await decisionContext(trx, context, estimateId, orderId, true);
    if (!source.canDecide || (input.mode === "correct" && !source.canCorrectDecision)) throw new AuthorizationAccessError();
    const operation = input.mode === "record" ? "record-decision" : "correct-decision";
    const hash = changeOrderFingerprint(input);
    const prior = await findChangeOrderOperation(trx, context, estimateId, submissionId, operation, hash, orderId);
    if (prior) {
      const recorded = await orderDecisions(trx, workspaceId, orderId).where("orderVersion", prior.saved.orderVersion).first<DecisionRow>();
      if (!recorded || snapshotHash !== frozen.hash) throw new EstimateChangeOrderConflictError();
      return decisionReceipt(order, recorded);
    }
    if (order.version !== expectedVersion || snapshotHash !== frozen.hash ||
        (input.mode === "correct" && input.previousDecisionId !== current?.id)) throw new EstimateChangeOrderConflictError();
    if (!source.active) throw new EstimateChangeOrderValidationError("The estimate and its related record must be active.");
    if (input.mode === "record" && !awaitingDecision) {
      throw new EstimateChangeOrderValidationError("Only an active shared change order awaiting a response can receive a decision.");
    }
    if (input.mode === "record" && !currentBasis) throw new EstimateChangeOrderConflictError();
    if (input.decisionDate > source.today) {
      throw new EstimateChangeOrderValidationError("The decision date cannot be later than today in the workspace timezone.");
    }
    const outcome = input.mode === "record" ? input.outcome : current?.outcome;
    if (!outcome) throw new EstimateChangeOrderConflictError();
    const decision: DecisionRow = {
      id: randomUUID(), orderVersion: order.version + 1, previousDecisionId: current?.id ?? null,
      outcome, decisionDate: input.decisionDate, channel: input.channel, note: input.note,
      reason: input.mode === "correct" ? input.reason : null,
    };
    await trx("estimate_change_order_decisions").insert({ ...decision, workspaceId, orderId, actorId: identity.userId,
      createdAt: trx.raw("clock_timestamp()") });
    const updated = await trx("estimate_change_orders").where({ workspaceId, estimateId, id: orderId, version: expectedVersion, status: order.status })
      .update({ status: outcome, version: decision.orderVersion, updatedAt: trx.fn.now() });
    if (!updated) throw new EstimateChangeOrderConflictError();
    if (input.mode === "record") await cancelQueuedChangeOrderDelivery(trx, workspaceId, orderId);
    await recordChangeOrderOperation(trx, context, orderId, decision.orderVersion, submissionId, operation, hash);
    return decisionReceipt(order, decision);
  });
}
