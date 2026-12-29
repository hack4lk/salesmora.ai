import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  createEstimateChangeOrderDraftSchema,
  estimateIdSchema,
  updateEstimateChangeOrderDraftSchema,
  type EstimateChangeOrderDraft,
  type PermissionId,
} from "@salesmora/contracts";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead, type WorkspaceIdentity } from "../authorization/store";
import {
  changeOrderFingerprint,
  changeOrderEditorSource,
  changeOrderNumber,
  changeOrderOperationReceipt,
  EstimateChangeOrderConflictError,
  EstimateChangeOrderValidationError,
  changeOrderDraft,
  loadChangeOrderContext,
  openChangeOrder,
  readChangeOrderRow,
  recordChangeOrderOperation,
  validateChangeOrderDraftContext,
  type EstimateChangeOrderReceipt,
} from "./change-order-context";

export class EstimateChangeOrderOpenError extends EstimateChangeOrderConflictError {
  constructor(readonly order: { id: string; number: string; status: string }) {
    super("This estimate already has an open change order.");
  }
}

export async function readEstimateChangeOrderContext(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], estimateId: string,
) {
  estimateIdSchema.parse(estimateId);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const source = await loadChangeOrderContext(trx, context, estimateId);
    const open = await openChangeOrder(trx, identity.workspaceId, estimateId);
    return {
      agreement: source.agreement,
      editor: await changeOrderEditorSource(trx, source),
      acceptedDeltaCents: source.agreement.agreedTotalCents - source.agreement.originalTotalCents,
      canCreate: source.active && source.canCreate && !open,
      openOrder: open ? { id: open.id, number: changeOrderNumber(open.sequence), status: open.status } : null,
    };
  });
}

async function reserveChangeLineIds(
  trx: Knex.Transaction, workspaceId: string, estimateId: string, orderId: string, lines: EstimateChangeOrderDraft["lines"],
) {
  const ids = lines.map(line => line.id);
  if (ids.length === 0) return;
  if (new Set(ids).size !== ids.length) throw new EstimateChangeOrderValidationError("Change order lines must have unique identifiers.");
  const existing = await trx("estimate_change_order_line_ids").where({ workspaceId, estimateId }).whereIn("id", ids)
    .select<{ id: string; orderId: string }[]>("id", "orderId");
  if (existing.some(line => line.orderId !== orderId)) throw new EstimateChangeOrderConflictError("A change order line is already in use.");
  const reserved = new Set(existing.map(line => line.id));
  const additions = ids.filter(id => !reserved.has(id)).map(id => ({ id, workspaceId, estimateId, orderId }));
  if (additions.length) await trx("estimate_change_order_line_ids").insert(additions);
}

export async function createEstimateChangeOrderDraft(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
): Promise<EstimateChangeOrderReceipt> {
  const input = createEstimateChangeOrderDraftSchema.parse(raw);
  const { workspaceId, estimateId, submissionId, draft } = input;
  if (workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const source = await loadChangeOrderContext(trx, context, estimateId, true);
    if (!source.canCreate) throw new AuthorizationAccessError();
    const hash = changeOrderFingerprint(input);
    const prior = await changeOrderOperationReceipt(trx, context, estimateId, submissionId, "create", hash);
    if (prior) return prior;
    validateChangeOrderDraftContext(source, draft);
    const open = await openChangeOrder(trx, workspaceId, estimateId, true);
    if (open) {
      if (open.customerId !== source.customerId) throw new EstimateChangeOrderConflictError("This estimate already has an open change order.");
      throw new EstimateChangeOrderOpenError({ id: open.id, number: changeOrderNumber(open.sequence), status: open.status });
    }
    const last = await trx("estimate_change_orders").where({ workspaceId, estimateId }).orderBy("sequence", "desc")
      .first<{ sequence: number }>("sequence");
    const orderId = randomUUID();
    const sequence = (last?.sequence ?? 0) + 1;
    const version = 1;
    await trx("estimate_change_orders").insert({
      id: orderId, workspaceId, estimateId, estimateSnapshotId: source.agreement.basis.estimateSnapshotId,
      customerId: source.customerId, sequence, version, draft: JSON.stringify(draft), status: "draft",
    });
    await reserveChangeLineIds(trx, workspaceId, estimateId, orderId, draft.lines);
    await recordChangeOrderOperation(trx, context, orderId, version, submissionId, "create", hash);
    return { orderId, number: changeOrderNumber(sequence), status: "draft", version };
  });
}

export async function updateEstimateChangeOrderDraft(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown,
): Promise<EstimateChangeOrderReceipt> {
  return saveChangeOrderDraftUpdate(db, identity, enabled, updateEstimateChangeOrderDraftSchema.parse(raw));
}

type DraftUpdate = ReturnType<typeof updateEstimateChangeOrderDraftSchema.parse>;
type DraftFieldUpdate = Omit<DraftUpdate, "draft"> & { fields: Partial<Omit<EstimateChangeOrderDraft, "internalNotes">> };

export function updateEstimateChangeOrderDraftFields(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], input: DraftFieldUpdate,
) {
  return saveChangeOrderDraftUpdate(db, identity, enabled, input);
}

async function saveChangeOrderDraftUpdate(
  db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], input: DraftUpdate | DraftFieldUpdate,
): Promise<EstimateChangeOrderReceipt> {
  const { workspaceId, estimateId, orderId, submissionId, expectedVersion } = input;
  if (workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const source = await loadChangeOrderContext(trx, context, estimateId, true);
    if (!source.canUpdate) throw new AuthorizationAccessError();
    const order = await readChangeOrderRow(trx, workspaceId, estimateId, orderId);
    const hash = changeOrderFingerprint(input);
    const prior = await changeOrderOperationReceipt(trx, context, estimateId, submissionId, "update", hash, orderId);
    if (prior) return prior;
    const draft = "draft" in input ? input.draft : { ...changeOrderDraft(order), ...input.fields };
    validateChangeOrderDraftContext(source, draft, order);
    if (order.status !== "draft" || order.version !== expectedVersion) throw new EstimateChangeOrderConflictError();
    await reserveChangeLineIds(trx, workspaceId, estimateId, orderId, draft.lines);
    const version = order.version + 1;
    const updated = await trx("estimate_change_orders").where({ workspaceId, estimateId, id: orderId, version: expectedVersion, status: "draft" })
      .update({ draft: JSON.stringify(draft), version, updatedAt: trx.fn.now() });
    if (!updated) throw new EstimateChangeOrderConflictError();
    await recordChangeOrderOperation(trx, context, orderId, version, submissionId, "update", hash);
    return { orderId, number: changeOrderNumber(order.sequence), status: "draft", version };
  });
}
