import type { Knex } from "knex";
import {
  estimateChangeOrderDocumentSchema,
  estimateChangeOrderShareableDraftSchema,
  estimateIdSchema,
  publicLinkTokenSchema,
  shareEstimateChangeOrderSchema,
  type EstimateChangeOrderDraft,
  type EstimateChangeOrderDocument,
  type PermissionId,
} from "@salesmora/contracts";
import { parseEstimateDecimal, reviewEstimateChangeOrderPricing } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead, type WorkspaceIdentity } from "../authorization/store";
import { isFeatureFlagEnabled } from "../feature-flags";
import { newPublicLinkToken, publicLinkTokenHash, recoverPublicLinkToken } from "../public-link-token";
import { consumePublicRead } from "../public-read-rate-limit";
import { readSharedChangeOrderDecision } from "./change-order-decisions";
import {
  changeOrderDraft,
  changeOrderEditorSource,
  changeOrderFingerprint,
  changeOrderNumber,
  changeOrderOperationReceipt,
  changeOrderSnapshotSchema,
  EstimateChangeOrderConflictError,
  EstimateChangeOrderValidationError,
  loadChangeOrderContext,
  readChangeOrderRow,
  readOrderSnapshot,
  recordChangeOrderOperation,
  validateChangeOrderDraftContext,
  type ChangeOrderContext,
  type ChangeOrderRow,
  type ChangeOrderStatus,
  type EstimateChangeOrderReceipt,
} from "./change-order-context";

type ChangeOrderLink = {
  workspaceId: string;
  orderId: string;
  tokenHash: string;
  encryptedToken: string;
  expiresAt: Date | null;
};

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function itemDescription(description: string, quantity: string, unitPrice: string) {
  return `${description} · ${quantity.trim()} × ${usd.format(Number(parseEstimateDecimal(unitPrice, 2, 7)) / 100)}`;
}

function documentLines(
  draft: EstimateChangeOrderDraft,
  source: ChangeOrderContext,
  priced: Extract<ReturnType<typeof reviewEstimateChangeOrderPricing>, { state: "ready" }>,
): EstimateChangeOrderDocument["lines"] {
  const items = new Map(source.agreement.items.map(item => [item.id, item]));
  const operations = new Map(draft.lines.map(line => [line.id, line]));
  return priced.lines.map(line => {
    const operation = operations.get(line.id);
    if (!operation) throw new EstimateChangeOrderValidationError("The reviewed change order lines are unavailable.");
    let removed = "";
    if (operation.kind !== "add") {
      const item = items.get(operation.sourceItemId);
      if (!item) throw new EstimateChangeOrderValidationError("The reviewed source item is unavailable.");
      removed = itemDescription(item.description, operation.affectedQuantity, item.unitPrice);
    }
    const added = operation.kind === "remove" ? "" : itemDescription(operation.item.description, operation.item.quantity, operation.item.unitPrice);
    return { id: line.id, kind: line.kind, description: [removed, added].filter(Boolean).join(" → "), subtotalDeltaCents: line.subtotalDeltaCents };
  });
}

function prepareChangeOrderPaper(source: ChangeOrderContext, order: ChangeOrderRow) {
  const draft = changeOrderDraft(order);
  const pricing = reviewEstimateChangeOrderPricing(source.agreement, draft);
  if (!source.active || order.customerId !== source.customerId || pricing.state === "stale") {
    return { draft, pricing: { state: "stale" as const }, snapshot: null, reviewHash: null,
      sharingIssue: "The estimate or agreed scope has changed. Review the current agreement before sharing." };
  }
  if (pricing.state !== "ready") {
    const sharingIssue = pricing.state === "blocked" && pricing.issue.code === "discount-exceeds-subtotal"
      ? "The fixed discount exceeds the revised subtotal. Update the scope before sharing."
      : "Complete the change order lines and review their pricing before sharing.";
    return { draft, pricing, snapshot: null, reviewHash: null, sharingIssue };
  }
  if (!estimateChangeOrderShareableDraftSchema.safeParse(draft).success) {
    return { draft, pricing, snapshot: null, reviewHash: null, sharingIssue: "Enter a title, reason, and scope before sharing." };
  }
  if (draft.validUntil && draft.validUntil < source.today) {
    return { draft, pricing, snapshot: null, reviewHash: null, sharingIssue: "Enter a valid-until date of today or later." };
  }

  const { name, address, phone, email, licenseLine } = source.snapshot.content.business;
  const document = estimateChangeOrderDocumentSchema.parse({
    number: changeOrderNumber(order.sequence),
    estimateNumber: source.snapshot.content.number,
    estimateRevision: source.snapshot.content.revision,
    title: draft.title, reason: draft.reason, scope: draft.scope,
    recipientName: source.snapshot.content.recipientName,
    validUntil: draft.validUntil || null,
    business: { name, address, phone, email, licenseLine },
    lines: documentLines(draft, source, pricing),
    originalTotalCents: pricing.originalTotalCents, before: pricing.before, after: pricing.after, deltaCents: pricing.deltaCents,
  });
  const snapshot = changeOrderSnapshotSchema.parse({
    basis: pricing.basis, document, agreedItems: pricing.items, depositReview: pricing.depositReview,
  });
  return {
    draft, pricing, snapshot, sharingIssue: null,
    reviewHash: changeOrderFingerprint({ orderId: order.id, version: order.version, contentHash: changeOrderFingerprint(snapshot) }),
  };
}

function sharedStatus(status: ChangeOrderStatus) {
  return status === "sent" || status === "published" || status === "accepted" || status === "declined";
}

export async function readEstimateChangeOrderReview(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], estimateId: string, orderId: string,
) {
  estimateIdSchema.parse(estimateId);
  estimateIdSchema.parse(orderId);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const source = await loadChangeOrderContext(trx, context, estimateId);
    const order = await readChangeOrderRow(trx, context.workspaceId, estimateId, orderId);
    if (order.customerId !== source.customerId) throw new AuthorizationAccessError();
    const summary = { id: order.id, number: changeOrderNumber(order.sequence), version: order.version, status: order.status };
    if (order.status !== "draft") {
      const { review: decisionReview, document, linkExpired } = await readSharedChangeOrderDecision(trx, source, order);
      const delivery = await trx("estimate_change_order_deliveries").where({ workspaceId: context.workspaceId, orderId })
        .first<{ status: "queued" | "sent" | "failed" | "cancelled" }>("status");
      return { ...summary, status: decisionReview.order.status, state: "shared" as const, document, delivery: delivery?.status ?? "not-sent",
        linkAvailable: source.active && !linkExpired && sharedStatus(order.status) &&
          await isFeatureFlagEnabled(trx, "estimate.sharing.enabled", context.workspaceId),
        decisionReview,
      };
    }

    const paper = prepareChangeOrderPaper(source, order);
    const canEdit = source.active && source.canUpdate;
    const canShare = !!paper.reviewHash && source.canSend &&
      await isFeatureFlagEnabled(trx, "estimate.sharing.enabled", context.workspaceId);
    return {
      ...summary, state: "draft" as const, canEdit, canShare, draft: paper.draft, pricing: paper.pricing,
      editor: await changeOrderEditorSource(trx, source),
      document: paper.snapshot?.document ?? null, reviewHash: paper.reviewHash, sharingIssue: paper.sharingIssue,
      today: source.today, recipientEmail: source.snapshot.content.recipientEmail,
    };
  });
}

/** Freeze the reviewed paper, mint the customer link, and enqueue private delivery in the same transaction. */
export async function shareEstimateChangeOrder(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
): Promise<EstimateChangeOrderReceipt> {
  const input = shareEstimateChangeOrderSchema.parse(raw);
  const { workspaceId, estimateId, orderId, submissionId, mode, expectedVersion } = input;
  if (workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const source = await loadChangeOrderContext(trx, context, estimateId, true);
    if (!source.canSend || !await isFeatureFlagEnabled(trx, "estimate.sharing.enabled", workspaceId)) throw new AuthorizationAccessError();
    const order = await readChangeOrderRow(trx, workspaceId, estimateId, orderId);
    const hash = changeOrderFingerprint(input);
    const prior = await changeOrderOperationReceipt(trx, context, estimateId, submissionId, mode, hash, orderId);
    if (prior) return prior;
    if (order.status !== "draft" || order.version !== expectedVersion) throw new EstimateChangeOrderConflictError();
    validateChangeOrderDraftContext(source, changeOrderDraft(order), order);

    const paper = prepareChangeOrderPaper(source, order);
    if (!paper.snapshot || !paper.reviewHash) {
      throw new EstimateChangeOrderValidationError(paper.sharingIssue ?? "Review the change order before sharing.");
    }
    if (paper.reviewHash !== input.reviewHash) throw new EstimateChangeOrderConflictError();

    const { document } = paper.snapshot;
    const { tokenHash, encryptedToken } = newPublicLinkToken();
    const version = order.version + 1;
    const status = mode === "publish" ? "published" : "sent";
    await trx("estimate_change_order_snapshots").insert({
      workspaceId, orderId, orderVersion: version, content: JSON.stringify(paper.snapshot), contentHash: changeOrderFingerprint(paper.snapshot),
    });
    await trx("estimate_change_order_links").insert({
      workspaceId, orderId, tokenHash, encryptedToken,
      expiresAt: document.validUntil ? trx.raw("((?::date + 1)::timestamp AT TIME ZONE ?)", [document.validUntil, source.timezone]) : null,
    });
    if (input.mode === "send") await trx("estimate_change_order_deliveries").insert({
      workspaceId, orderId, recipient: input.recipientEmail, subject: input.subject, requestedBy: identity.userId,
    });
    const updated = await trx("estimate_change_orders").where({ workspaceId, estimateId, id: orderId, version: expectedVersion, status: "draft" })
      .update({ version, status, updatedAt: trx.fn.now() });
    if (!updated) throw new EstimateChangeOrderConflictError();
    await recordChangeOrderOperation(trx, context, orderId, version, submissionId, mode, hash);
    return { orderId, version, number: document.number, status };
  });
}

export async function readEstimateChangeOrderCustomerLink(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], estimateId: string, orderId: string,
) {
  estimateIdSchema.parse(estimateId);
  estimateIdSchema.parse(orderId);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const source = await loadChangeOrderContext(trx, context, estimateId);
    const order = await readChangeOrderRow(trx, context.workspaceId, estimateId, orderId);
    if (!source.active || order.customerId !== source.customerId || !sharedStatus(order.status) ||
        !await isFeatureFlagEnabled(trx, "estimate.sharing.enabled", context.workspaceId) ||
        !await readOrderSnapshot(trx, context.workspaceId, order)) throw new AuthorizationAccessError();
    const link = await trx<ChangeOrderLink>("estimate_change_order_links").where({ workspaceId: context.workspaceId, orderId })
      .whereRaw('("expiresAt" IS NULL OR "expiresAt" > clock_timestamp())').first();
    if (!link) throw new AuthorizationAccessError();
    return { token: recoverPublicLinkToken(link.encryptedToken, link.tokenHash) };
  });
}

type PublicChangeOrderRead =
  | { state: "ready"; document: EstimateChangeOrderDocument }
  | { state: "expired" | "withdrawn" | "unavailable" | "not-found" | "rate-limited" };

/** The public boundary returns only the immutable customer document. */
export async function readPublicEstimateChangeOrder(db: Knex, token: string, requesterKey: string): Promise<PublicChangeOrderRead> {
  if (!await consumePublicRead(db, "change-order-public", requesterKey)) return { state: "rate-limited" };
  if (!publicLinkTokenSchema.safeParse(token).success) return { state: "not-found" };
  const tokenHash = publicLinkTokenHash(token);
  const candidate = await db<ChangeOrderLink>("estimate_change_order_links").where({ tokenHash }).first("workspaceId", "orderId");
  if (!candidate) return { state: "not-found" };
  return db.transaction(async trx => {
    const { workspaceId, orderId } = candidate;
    const workspace = await trx("workspaces").where({ id: workspaceId }).whereNull("suspendedAt").whereNull("deletionRequestedAt")
      .forShare().first("id");
    if (!workspace || !await isFeatureFlagEnabled(trx, "estimate.sharing.enabled", workspaceId)) return { state: "not-found" };
    const link = await trx("estimate_change_order_links").where({ workspaceId, orderId, tokenHash })
      .select(trx.raw('("expiresAt" <= clock_timestamp()) AS expired')).first<{ expired: boolean | null }>();
    const order = await trx<ChangeOrderRow>("estimate_change_orders").where({ workspaceId, id: orderId })
      .first("id", "status", "estimateId", "estimateSnapshotId", "sequence", "version");
    if (!link || !order) return { state: "not-found" };
    if (order.status === "withdrawn") return { state: "withdrawn" };
    if (order.status === "expired" || link.expired) return { state: "expired" };
    if (!sharedStatus(order.status)) return { state: "unavailable" };
    const source = await trx("estimates").where({ workspaceId, id: order.estimateId, status: "accepted" }).first("id");
    const snapshot = source && await readOrderSnapshot(trx, workspaceId, order);
    return snapshot ? { state: "ready", document: snapshot.snapshot.document } : { state: "unavailable" };
  });
}
