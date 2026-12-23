import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  invoiceDeliveryQueueResultSchema,
  invoiceDeliveryReadSchema,
  invoiceDeliveryRequestSchema,
  invoiceIssuanceReviewQuerySchema,
  type AuthorizationContext,
  type InvoiceEmailInput,
  type PermissionId,
} from "@salesmora/contracts";
import { authorize, resolveAuthorizedCollectionScope } from "@salesmora/domain";
import {
  AuthorizationAccessError,
  WorkspaceSuspendedError,
  withCurrentWorkspaceMutation,
  withWorkspaceAuthorization,
  type WorkspaceIdentity,
} from "../authorization/store";
import { withoutSuspendedWorkspaces } from "../accounts/workspace-hold";
import { isFeatureFlagEnabled } from "../feature-flags";
import { invoiceEmailDeliveryAvailable } from "../email/transport";
import { InvoiceDraftConflictError, InvoiceDraftValidationError } from "./drafts";
import { ensureInvoicePublicLinkInTransaction } from "./public-links";
import { verifyInvoiceIssuedSnapshot } from "./issuance";
import { recoverPublicLinkToken } from "../public-link-token";
import { currentInvoiceCustomerResponse } from "./customer-responses";
import { enqueueSlackInvoiceEmailFailure } from "../integrations/slack-deliveries";

type DeliveryRow = {
  id: string;
  workspaceId: string;
  invoiceId: string;
  requestedBy: string | null;
  recipient: string;
  recipientHash: string;
  subject: string;
  status: "queued" | "sent" | "failed";
  idempotencyKey: string;
  requestHash: string;
  attemptCount: number;
  queuedAt: Date | string;
  nextAttemptAt: Date | string;
  sentAt: Date | string | null;
  failedAt: Date | string | null;
  providerMessageId: string | null;
  failureCode: FailureCode | null;
};

type IssuanceRow = {
  workspaceId: string;
  invoiceId: string;
  number: number;
  snapshot: unknown;
  snapshotHash: string;
};

type Candidate = Pick<DeliveryRow, "id" | "workspaceId" | "invoiceId" | "requestedBy">;
type FailureCode = "authorization" | "inactive" | "invalid" | "transport";

export type InvoiceEmailDelivery = InvoiceEmailInput & {
  id: string;
  queuedAt: Date | string;
  replyTo?: string;
};

export const invoiceDeliveryFailureMessages: Record<FailureCode, string> = {
  authorization: "Delivery stopped because the sender no longer has access to send this invoice.",
  inactive: "Delivery stopped because invoice sharing or its secure customer link is no longer active.",
  invalid: "Delivery stopped because the frozen invoice or customer link could not be verified.",
  transport: "The email could not be sent within the retry window. Review the recipient before trying again.",
};

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function iso(value: Date | string | null) {
  return value === null ? null : new Date(value).toISOString();
}

function requireRead(context: AuthorizationContext, invoiceId: string) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!scope.allowed || scope.scope !== "workspace" || !authorize(context, {
    permission: "invoices.read",
    resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed) throw new AuthorizationAccessError();
}

function maySend(context: AuthorizationContext, invoiceId: string) {
  return authorize(context, {
    permission: "invoices.send",
    resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed;
}

function mayIssue(context: AuthorizationContext, invoiceId: string) {
  return authorize(context, {
    permission: "invoices.issue",
    resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed;
}

function rowResult(row: DeliveryRow) {
  return invoiceDeliveryQueueResultSchema.parse({ state: row.status, deliveryId: row.id });
}

export async function canQueueInvoiceEmail(trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string) {
  requireRead(context, invoiceId);
  return maySend(context, invoiceId) &&
    invoiceEmailDeliveryAvailable(process.env.BETTER_AUTH_URL ?? "") &&
    await isFeatureFlagEnabled(trx, "invoice.sharing.enabled", context.workspaceId);
}

export async function readInvoiceDelivery(
  db: Knex,
  identity: WorkspaceIdentity,
  enabled: readonly PermissionId[],
  raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    requireRead(context, input.invoiceId);
    const invoice = await trx("invoices").where({
      workspaceId: context.workspaceId,
      id: input.invoiceId,
    }).first("id");
    if (!invoice) throw new AuthorizationAccessError();

    const issuance = await trx<IssuanceRow>("invoiceIssuances")
      .where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId })
      .first("workspaceId", "invoiceId", "number", "snapshot", "snapshotHash");
    const snapshot = issuance
      ? verifyInvoiceIssuedSnapshot(issuance.snapshot, issuance.number, issuance.snapshotHash)
      : null;
    const latest = await trx<DeliveryRow>("invoiceDeliveries")
      .where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId })
      .orderBy("queuedAt", "desc").orderBy("id", "desc").first();
    const voided = issuance && await trx("invoiceVoids")
      .where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId }).first("id");
    const enabledForWorkspace = await isFeatureFlagEnabled(
      trx,
      "invoice.sharing.enabled",
      context.workspaceId,
    );
    const canCreateLink = !voided && enabledForWorkspace && mayIssue(context, input.invoiceId);
    const activeLink = canCreateLink && issuance
      ? await trx("invoicePublicLinks").where({
        workspaceId: context.workspaceId,
        invoiceId: input.invoiceId,
      }).whereNull("revokedAt").first<{ tokenHash: string; encryptedToken: string | null }>(
        "tokenHash", "encryptedToken",
      )
      : null;
    let publicLinkPath: string | null = null;
    if (activeLink) {
      if (!activeLink.encryptedToken) throw new Error("The active invoice link cannot be recovered.");
      publicLinkPath = `/i/${recoverPublicLinkToken(activeLink.encryptedToken, activeLink.tokenHash)}`;
    }
    const updatedAt = latest ? iso(latest.sentAt ?? latest.failedAt ?? latest.queuedAt) : null;
    return invoiceDeliveryReadSchema.parse({
      state: "ready",
      invoiceId: input.invoiceId,
      canSend: !voided && maySend(context, input.invoiceId),
      canCreateLink,
      deliveryAvailable: !voided && enabledForWorkspace &&
        invoiceEmailDeliveryAvailable(process.env.BETTER_AUTH_URL ?? ""),
      publicLinkPath,
      customerResponse: issuance
        ? await currentInvoiceCustomerResponse(trx, context.workspaceId, input.invoiceId, issuance.snapshotHash)
        : null,
      recipientEmail: latest?.recipient ?? (snapshot?.content.recipientEmail || null),
      delivery: {
        state: latest?.status ?? "not-sent",
        recipientEmail: latest?.recipient ?? null,
        updatedAt,
        nextAttemptAt: latest?.status === "queued" ? iso(latest.nextAttemptAt) : null,
        failureMessage: latest?.failureCode ? invoiceDeliveryFailureMessages[latest.failureCode] : null,
      },
    });
  });
}

export async function createInvoiceDelivery(
  db: Knex,
  identity: WorkspaceIdentity,
  enabled: readonly PermissionId[],
  raw: unknown,
) {
  const input = invoiceDeliveryRequestSchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    if (!await canQueueInvoiceEmail(trx, context, input.invoiceId)) {
      throw new AuthorizationAccessError();
    }
    const issuance = await trx<IssuanceRow>("invoiceIssuances")
      .where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId })
      .first("workspaceId", "invoiceId", "number", "snapshot", "snapshotHash");
    if (!issuance) throw new AuthorizationAccessError();
    const snapshot = verifyInvoiceIssuedSnapshot(issuance.snapshot, issuance.number, issuance.snapshotHash);
    if (input.expectedSnapshotHash !== issuance.snapshotHash) throw new InvoiceDraftConflictError();
    if (await trx("invoiceVoids").where({
      workspaceId: context.workspaceId, invoiceId: input.invoiceId,
    }).first("id")) {
      throw new InvoiceDraftValidationError("A void invoice cannot be sent.");
    }

    const requestHash = hash(input);
    const idempotencyKey = `invoice-delivery-${input.submissionId}`;
    const prior = await trx<DeliveryRow>("invoiceDeliveries")
      .where({ workspaceId: context.workspaceId, idempotencyKey })
      .forUpdate()
      .first();
    if (prior) {
      if (prior.requestHash !== requestHash || prior.invoiceId !== input.invoiceId ||
          prior.requestedBy !== context.userId) throw new InvoiceDraftConflictError();
      return rowResult(prior);
    }

    const queued = await trx<DeliveryRow>("invoiceDeliveries")
      .where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId, status: "queued" })
      .forUpdate()
      .first();
    if (queued) throw new InvoiceDraftConflictError();

    await ensureInvoicePublicLinkInTransaction(trx, context.workspaceId, input.invoiceId);
    const subject = `Invoice ${snapshot.content.number} from ${snapshot.content.business.name}`
      .replace(/[\r\n]+/g, " ").slice(0, 240);
    const recipientHash = createHash("sha256")
      .update(input.recipientEmail.toLocaleLowerCase("en-US"))
      .digest("hex");
    const id = randomUUID();
    const [delivery] = await trx<DeliveryRow>("invoiceDeliveries").insert({
      id,
      workspaceId: context.workspaceId,
      invoiceId: input.invoiceId,
      requestedBy: context.userId,
      recipient: input.recipientEmail,
      recipientHash,
      subject,
      status: "queued",
      idempotencyKey,
      requestHash,
    }).returning("*");
    return rowResult(delivery);
  });
}

async function fail(trx: Knex.Transaction, delivery: Candidate, code: FailureCode) {
  await trx("invoiceDeliveries").where({ id: delivery.id, status: "queued" }).update({
    status: "failed",
    failedAt: trx.fn.now(),
    failureCode: code,
  });
}

async function claim(trx: Knex.Transaction, id: string) {
  return trx<DeliveryRow>("invoiceDeliveries").where({ id, status: "queued" })
    .where("nextAttemptAt", "<=", trx.raw("clock_timestamp()"))
    .forUpdate()
    .skipLocked()
    .first();
}

async function deliveryContent(
  trx: Knex.Transaction,
  delivery: DeliveryRow,
): Promise<InvoiceEmailDelivery | null> {
  const issuance = await trx<IssuanceRow>("invoiceIssuances").where({
    workspaceId: delivery.workspaceId,
    invoiceId: delivery.invoiceId,
  }).first();
  if (!issuance) return null;

  let snapshot;
  try {
    snapshot = verifyInvoiceIssuedSnapshot(issuance.snapshot, issuance.number, issuance.snapshotHash);
  } catch (error) {
    if (error instanceof InvoiceDraftValidationError) return null;
    throw error;
  }
  const link = await trx("invoicePublicLinks").where({
    workspaceId: delivery.workspaceId,
    invoiceId: delivery.invoiceId,
  }).whereNull("revokedAt").forUpdate().first<{
    tokenHash: string;
    encryptedToken: string | null;
  }>("tokenHash", "encryptedToken");
  if (!link?.encryptedToken) return null;

  let token: string;
  try {
    token = recoverPublicLinkToken(link.encryptedToken, link.tokenHash);
  } catch {
    return null;
  }
  const content = snapshot.content;
  return {
    id: delivery.id,
    queuedAt: delivery.queuedAt,
    baseURL: process.env.BETTER_AUTH_URL ?? "",
    token,
    to: delivery.recipient,
    subject: delivery.subject,
    businessName: content.business.name,
    recipientName: content.recipientName,
    number: content.number,
    name: content.name,
    totalCents: snapshot.amounts.totalCents,
    dueDate: content.dueDate,
    ...(content.business.email ? { replyTo: content.business.email } : {}),
  };
}

/** Revalidates sender access and the frozen invoice immediately before transport. */
export async function processInvoiceEmails(
  db: Knex,
  enabled: readonly PermissionId[],
  send: (mail: InvoiceEmailDelivery) => Promise<{ providerMessageId: string }>,
  limit = 10,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError("Invalid invoice delivery batch size.");
  }
  const summary = { sent: 0, retryPending: 0, failed: 0 };
  const candidates: Candidate[] = await withoutSuspendedWorkspaces(
    db("invoiceDeliveries"),
    "invoiceDeliveries.workspaceId",
  ).where({ status: "queued" }).where("nextAttemptAt", "<=", db.raw("clock_timestamp()"))
    .orderBy("nextAttemptAt").orderBy("id").limit(limit)
    .select("id", "workspaceId", "invoiceId", "requestedBy");

  for (const candidate of candidates) {
    try {
      if (!candidate.requestedBy) throw new AuthorizationAccessError();
      if (!await isFeatureFlagEnabled(db, "invoice.sharing.enabled", candidate.workspaceId)) {
        await db.transaction(async trx => {
          await trx("workspaces").where({ id: candidate.workspaceId }).forShare().first("id");
          const delivery = await claim(trx, candidate.id);
          if (delivery) {
            await fail(trx, delivery, "inactive");
            summary.failed++;
          }
        });
        continue;
      }

      await withWorkspaceAuthorization(db, {
        workspaceId: candidate.workspaceId,
        userId: candidate.requestedBy,
      }, enabled, false, async (trx, context) => {
        const delivery = await claim(trx, candidate.id);
        if (!delivery) return;
        requireRead(context, delivery.invoiceId);
        if (!maySend(context, delivery.invoiceId)) {
          await fail(trx, delivery, "authorization");
          summary.failed++;
          return;
        }
        if (await trx("invoiceVoids").where({
          workspaceId: context.workspaceId, invoiceId: delivery.invoiceId,
        }).first("id")) {
          await fail(trx, delivery, "inactive");
          summary.failed++;
          return;
        }
        const link = await trx("invoicePublicLinks").where({
          workspaceId: context.workspaceId,
          invoiceId: delivery.invoiceId,
        }).whereNull("revokedAt").first("id");
        if (!link) {
          await fail(trx, delivery, "inactive");
          summary.failed++;
          return;
        }
        const mail = await deliveryContent(trx, delivery);
        if (!mail) {
          await fail(trx, delivery, "invalid");
          summary.failed++;
          return;
        }

        const attempts = delivery.attemptCount + 1;
        let receipt: { providerMessageId: string };
        try {
          receipt = await send(mail);
          if (!receipt.providerMessageId || /[\r\n]/.test(receipt.providerMessageId)) {
            throw new Error("Missing invoice delivery receipt.");
          }
        } catch {
          if (attempts >= 5) {
            await fail(trx, delivery, "transport");
            await trx("invoiceDeliveries").where({ id: delivery.id }).update({ attemptCount: attempts });
            await enqueueSlackInvoiceEmailFailure(trx, delivery.workspaceId, delivery.invoiceId, delivery.id);
            summary.failed++;
          } else {
            await trx("invoiceDeliveries").where({ id: delivery.id }).update({
              attemptCount: attempts,
              nextAttemptAt: new Date(Date.now() + 60_000 * 2 ** (attempts - 1)),
            });
            summary.retryPending++;
          }
          return;
        }

        await trx("invoiceDeliveries").where({ id: delivery.id }).update({
          status: "sent",
          attemptCount: attempts,
          sentAt: trx.fn.now(),
          providerMessageId: receipt.providerMessageId,
          failureCode: null,
        });
        summary.sent++;
      });
    } catch (error) {
      if (error instanceof WorkspaceSuspendedError) continue;
      if (!(error instanceof AuthorizationAccessError)) throw error;
      await db.transaction(async trx => {
        await trx("workspaces").where({ id: candidate.workspaceId }).forShare().first("id");
        const delivery = await claim(trx, candidate.id);
        if (delivery) {
          await fail(trx, delivery, "authorization");
          summary.failed++;
        }
      });
    }
  }
  return summary;
}
