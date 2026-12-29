import type { Knex } from "knex";
import { estimateEmailDestinationSchema, type PermissionId } from "@salesmora/contracts";
import { AuthorizationAccessError, withCurrentWorkspaceRead, WorkspaceSuspendedError } from "../authorization/store";
import { withoutSuspendedWorkspaces } from "../accounts/workspace-hold";
import { isFeatureFlagEnabled } from "../feature-flags";
import { recoverPublicLinkToken } from "../public-link-token";
import { EstimateChangeOrderValidationError, loadChangeOrderContext, readOrderSnapshot, type ChangeOrderRow } from "./change-order-context";

type DeliveryRow = {
  workspaceId: string; orderId: string; requestedBy: string | null; status: string;
  queuedAt: Date; subject: string; recipient: string; attemptCount: number;
};
type Candidate = Pick<DeliveryRow, "workspaceId" | "orderId" | "requestedBy">;

export type EstimateChangeOrderEmail = {
  orderId: string;
  queuedAt: Date;
  recipient: string;
  subject: string;
  token: string;
  businessName: string;
  replyTo: string;
  recipientName: string;
  number: string;
  title: string;
};

const now = (db: Knex) => db.raw("clock_timestamp()");
const scope = ({ workspaceId, orderId }: Candidate) => ({ workspaceId, orderId, status: "queued" });
const deliveries = "estimate_change_order_deliveries";
const permissions = ["estimates.read", "estimates.send", "customers.read", "jobs.read", "leads.read"] as const satisfies readonly PermissionId[];

function claim(trx: Knex.Transaction, candidate: Candidate) {
  return trx<DeliveryRow>(deliveries).where(scope(candidate))
    .where("nextAttemptAt", "<=", now(trx)).forUpdate().skipLocked().first();
}

/** Hold workspace authority through transport, so a decision or access change cannot race a send. */
export async function processEstimateChangeOrderEmails(
  db: Knex, send: (mail: EstimateChangeOrderEmail) => Promise<{ providerMessageId: string }>, limit = 10,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("Invalid change order delivery batch size.");
  const summary = { sent: 0, retryPending: 0, failed: 0 };
  const candidates = await withoutSuspendedWorkspaces(db(deliveries), `${deliveries}.workspaceId`)
    .where({ status: "queued" }).where("nextAttemptAt", "<=", now(db)).orderBy("nextAttemptAt").orderBy("orderId").limit(limit)
    .select<Candidate[]>("workspaceId", "orderId", "requestedBy");
  for (const candidate of candidates) {
    const { workspaceId, orderId, requestedBy } = candidate;
    async function fail(trx: Knex.Transaction, attemptCount?: number) {
      await trx(deliveries).where(scope(candidate)).update({ status: "failed", ...(attemptCount !== undefined && { attemptCount }) });
      summary.failed++;
    }
    try {
      if (!requestedBy) throw new AuthorizationAccessError();
      await withCurrentWorkspaceRead(db, { workspaceId, userId: requestedBy }, permissions, async (trx, authority) => {
        const delivery = await claim(trx, candidate);
        if (!delivery) return;
        const order = await trx<ChangeOrderRow>("estimate_change_orders").where({ workspaceId, id: orderId })
          .first("id", "estimateId", "estimateSnapshotId", "customerId", "sequence", "version", "status");
        if (!order || order.status !== "sent" || !await isFeatureFlagEnabled(trx, "estimate.sharing.enabled", workspaceId)) {
          await fail(trx); return;
        }
        const source = await loadChangeOrderContext(trx, authority, order.estimateId);
        const link = await trx("estimate_change_order_links").where({ workspaceId, orderId })
          .whereRaw('("expiresAt" IS NULL OR "expiresAt" > clock_timestamp())')
          .first<{ tokenHash: string; encryptedToken: string }>("tokenHash", "encryptedToken");
        const frozen = await readOrderSnapshot(trx, workspaceId, order);
        const destination = estimateEmailDestinationSchema.safeParse({ recipientEmail: delivery.recipient, subject: delivery.subject });
        if (!source.active || !source.canSend || order.customerId !== source.customerId || !link || !frozen || !destination.success) {
          await fail(trx); return;
        }
        let token: string;
        try { token = recoverPublicLinkToken(link.encryptedToken, link.tokenHash); }
        catch { await fail(trx); return; }
        const document = frozen.snapshot.document;
        const attemptCount = delivery.attemptCount + 1;
        let providerMessageId: string;
        try {
          ({ providerMessageId } = await send({
            orderId, queuedAt: delivery.queuedAt, recipient: destination.data.recipientEmail, subject: destination.data.subject,
            token, businessName: document.business.name, replyTo: document.business.email, recipientName: document.recipientName,
            number: document.number, title: document.title,
          }));
          if (!providerMessageId || /[\r\n]/.test(providerMessageId)) throw new Error("Missing delivery receipt.");
        } catch {
          if (attemptCount >= 5) await fail(trx, attemptCount);
          else {
            await trx(deliveries).where(scope(candidate)).update({
              attemptCount, nextAttemptAt: new Date(Date.now() + 60_000 * 2 ** (attemptCount - 1)),
            });
            summary.retryPending++;
          }
          return;
        }
        await trx(deliveries).where(scope(candidate)).update({ status: "sent", attemptCount, providerMessageId, sentAt: now(trx) });
        summary.sent++;
      });
    } catch (error) {
      if (error instanceof WorkspaceSuspendedError) continue;
      if (!(error instanceof AuthorizationAccessError || error instanceof EstimateChangeOrderValidationError)) throw error;
      await db.transaction(async trx => {
        const workspace = await trx("workspaces").where({ id: workspaceId }).whereNull("suspendedAt").forShare().first("id");
        if (workspace && await claim(trx, candidate)) await fail(trx);
      });
    }
  }
  return summary;
}
