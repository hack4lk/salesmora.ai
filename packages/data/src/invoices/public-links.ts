import { squareCheckoutAllowedForWorkspace } from '../integrations/square';
import { squareCheckouts } from '../integrations/square-checkout-store';
import { randomUUID } from "node:crypto";
import type { Knex } from "knex";
import {
  invoiceIssuanceReviewQuerySchema,
  invoicePublicTokenSchema,
  invoiceCustomerDecisionRequestSchema,
  publicInvoiceReadSchema,
  type AuthorizationContext,
  type InvoiceIssuedSnapshot,
  type PermissionId,
  type PublicInvoiceRead,
} from "@salesmora/contracts";
import { authorize, resolveAuthorizedCollectionScope } from "@salesmora/domain";
import { AuthorizationAccessError, withCurrentWorkspaceMutation, type WorkspaceIdentity } from "../authorization/store";
import { decryptFile, deserializeDekEnvelope, deserializeFileCiphertext } from "../files/encryption";
import type { StorageAdapter } from "../files/storage-adapter";
import { isFeatureFlagEnabled } from "../feature-flags";
import { consumePublicRead } from "../public-read-rate-limit";
import {
  newPublicLinkToken,
  publicLinkTokenHash,
  recoverPublicLinkToken,
} from "../public-link-token";
import { InvoiceDraftValidationError } from "./drafts";
import { verifyInvoiceIssuedSnapshot } from "./issuance";
import { currentInvoicePayment } from "./payments";
import { currentInvoiceCustomerResponse, recordInvoiceResponseInTransaction } from "./customer-responses";

type LinkRow = {
  id: string;
  workspaceId: string;
  invoiceId: string;
  linkVersion: number;
  tokenHash: string;
  encryptedToken: string | null;
  revokedAt: Date | null;
  viewCount: number;
  firstViewedAt: Date | null;
};

type IssuanceRow = {
  workspaceId: string;
  invoiceId: string;
  number: number;
  snapshot: unknown;
  snapshotHash: string;
};

type PublicInvoiceInactive = {
  state: "not-found" | "rate-limited" | "unavailable";
};

type PublicInvoiceReady = Extract<PublicInvoiceRead, { state: "ready" }>;

type FeatureFlagCheck = (
  trx: Knex.Transaction,
  workspaceId: string,
) => Promise<boolean>;

function mayIssue(context: AuthorizationContext, invoiceId: string) {
  return authorize(context, {
    permission: "invoices.issue",
    resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed;
}

function requireRead(context: AuthorizationContext, invoiceId: string) {
  const scope = resolveAuthorizedCollectionScope(context, "invoices.read");
  if (!scope.allowed || scope.scope !== "workspace" || !authorize(context, {
    permission: "invoices.read",
    resource: { kind: "invoice", id: invoiceId, workspaceId: context.workspaceId },
  }).allowed) throw new AuthorizationAccessError();
}

async function invoiceLogoFile(trx: Knex.Transaction, workspaceId: string, path: string, lock: boolean) {
  const query = trx("files").where({
    workspaceId,
    id: path.split("/").at(-1),
    entityType: "estimate-business-profile-logo",
    entityId: workspaceId,
    status: "ready",
    mimeType: "image/webp",
    categoryTag: "saved",
  }).whereNull("deletedAt");
  if (lock) query.forShare();
  return query.first<{ storageKey: string; encryptedDekB64: string }>("storageKey", "encryptedDekB64");
}

async function withPublicInvoice<T>(
  db: Knex,
  token: string,
  requesterKey: string,
  use: (
    trx: Knex.Transaction,
    issuance: IssuanceRow,
    link: LinkRow,
    now: Date,
    snapshot: InvoiceIssuedSnapshot,
    response: PublicInvoiceReady,
  ) => Promise<T>,
  allowed: FeatureFlagCheck = (trx, workspaceId) =>
    isFeatureFlagEnabled(trx, "invoice.sharing.enabled", workspaceId),
  mutation = false,
): Promise<{ state: "ready"; value: T } | PublicInvoiceInactive> {
  if (!await consumePublicRead(db, "invoice-public", requesterKey)) {
    return { state: "rate-limited" };
  }
  if (!invoicePublicTokenSchema.safeParse(token).success) return { state: "not-found" };

  const tokenHash = publicLinkTokenHash(token);
  const candidate = await db<LinkRow>("invoicePublicLinks")
    .where({ tokenHash })
    .first("workspaceId", "id");
  if (!candidate) return { state: "not-found" };

  return db.transaction(async trx => {
    const workspaceQuery = trx("workspaces")
      .where({ id: candidate.workspaceId })
      .whereNull("deletionRequestedAt");
    if (mutation) workspaceQuery.forUpdate();
    else workspaceQuery.forShare();
    const workspace = await workspaceQuery.first("id");
    if (!workspace) return { state: "not-found" };

    const link = await trx<LinkRow>("invoicePublicLinks")
      .where({ workspaceId: workspace.id, id: candidate.id, tokenHash })
      .whereNull("revokedAt")
      .forUpdate()
      .first();
    if (!link) return { state: "not-found" };

    const issuance = await trx<IssuanceRow>("invoiceIssuances")
      .where({ workspaceId: workspace.id, invoiceId: link.invoiceId })
      .first();
    if (!issuance) return { state: "unavailable" };
    if (await trx("invoiceVoids").where({ workspaceId: workspace.id, invoiceId: link.invoiceId }).first("id")) {
      return { state: "not-found" };
    }
    if (!await allowed(trx, workspace.id)) return { state: "unavailable" };

    let snapshot;
    try {
      snapshot = verifyInvoiceIssuedSnapshot(issuance.snapshot, issuance.number, issuance.snapshotHash);
    } catch (error) {
      if (error instanceof InvoiceDraftValidationError) {
        return { state: "unavailable" };
      }
      throw error;
    }

    const { rows } = await trx.raw<{ rows: { now: Date; today: string }[] }>(`
      SELECT instant AS now, to_char(instant AT TIME ZONE workspace.timezone, 'YYYY-MM-DD') AS today
      FROM workspaces AS workspace
      CROSS JOIN (SELECT clock_timestamp() AS instant) AS clock
      WHERE workspace.id = ?
    `, [workspace.id]);
    if (!rows[0]) return { state: "unavailable" };

    const now = rows[0].now;
    const customerResponse = await currentInvoiceCustomerResponse(
      trx, workspace.id, link.invoiceId, issuance.snapshotHash,
    );
    const total = snapshot.amounts.totalCents;
    const payment = await currentInvoicePayment(trx, workspace.id, link.invoiceId, total);
    const paymentStatus = total === 0
      ? "no-payment-required"
      : payment ? "paid"
        : snapshot.content.dueDate < rows[0].today ? "overdue" : "unpaid";
    const squarePayment = squareCheckoutAllowedForWorkspace(process.env, workspace.id) && !payment && customerResponse.status !== "declined"
      ? await trx(squareCheckouts).where({
        workspaceId: workspace.id, invoiceId: link.invoiceId, snapshotHash: issuance.snapshotHash,
      }).whereIn("status", ["ready", "queued"]).first<{ paymentUrl: string | null; status: "ready" | "queued" }>("paymentUrl", "status") : undefined;
    const response = publicInvoiceReadSchema.parse({
      state: "ready",
      paymentStatus,
      ...(squarePayment?.paymentUrl && { squarePaymentUrl: squarePayment.paymentUrl }),
      ...(squarePayment?.status === "queued" && { squarePaymentPending: true }),
      invoiceId: link.invoiceId,
      snapshotHash: issuance.snapshotHash,
      customerResponse,
      paper: {
        number: snapshot.content.number,
        content: {
          name: snapshot.content.name,
          recipientName: snapshot.content.recipientName,
          recipientEmail: snapshot.content.recipientEmail,
          serviceAddress: snapshot.content.serviceAddress,
          issueDate: snapshot.content.issueDate,
          dueDate: snapshot.content.dueDate,
          preparedBy: snapshot.content.preparedBy,
          scope: snapshot.content.scope,
          message: snapshot.content.message,
          paymentTerms: snapshot.content.paymentTerms,
          termsNote: snapshot.content.termsNote,
          items: snapshot.content.items,
          discount: snapshot.content.discount,
          taxRate: snapshot.content.taxRate,
          ...(snapshot.content.paymentLink === undefined || customerResponse.status === "declined"
            ? {}
            : { paymentLink: snapshot.content.paymentLink }),
          business: {
            name: snapshot.content.business.name,
            address: snapshot.content.business.address,
            phone: snapshot.content.business.phone,
            email: snapshot.content.business.email,
            licenseLine: snapshot.content.business.licenseLine,
            logoPath: snapshot.content.business.logoPath
              ? `/api/public/invoices/${token}/logo`
              : null,
          },
        },
        amounts: snapshot.amounts,
      },
    });
    if (response.state !== "ready") return { state: "unavailable" };
    return { state: "ready", value: await use(trx, issuance, link, now, snapshot, response) };
  });
}

export async function createInvoicePublicLink(
  db: Knex,
  identity: WorkspaceIdentity,
  enabled: readonly PermissionId[],
  raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();

  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireRead(context, input.invoiceId);
    if (!mayIssue(context, input.invoiceId)) throw new AuthorizationAccessError();
    return ensureInvoicePublicLinkInTransaction(trx, context.workspaceId, input.invoiceId);
  });
}

export async function ensureInvoicePublicLinkInTransaction(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
) {
  // The workspace lock serializes lifecycle changes without updating immutable issuance rows.
  if (!await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id")) {
    throw new AuthorizationAccessError();
  }
  if (!await isFeatureFlagEnabled(trx, "invoice.sharing.enabled", workspaceId)) {
    throw new AuthorizationAccessError();
  }
  const issuance = await trx<IssuanceRow>("invoiceIssuances")
    .where({ workspaceId, invoiceId })
    .first("workspaceId", "invoiceId");
  if (!issuance) throw new AuthorizationAccessError();
  if (await trx("invoiceVoids").where({ workspaceId, invoiceId }).first("id")) {
    throw new InvoiceDraftValidationError("A void invoice cannot be shared.");
  }

  const active = await trx<LinkRow>("invoicePublicLinks")
    .where({ workspaceId, invoiceId })
    .whereNull("revokedAt")
    .forUpdate()
    .first();
  if (active) {
    if (!active.encryptedToken) throw new Error("The active invoice link cannot be recovered.");
    return {
      state: "active" as const,
      token: recoverPublicLinkToken(active.encryptedToken, active.tokenHash),
      linkVersion: active.linkVersion,
    };
  }

  const previous = await trx<LinkRow>("invoicePublicLinks")
    .where({ workspaceId, invoiceId })
    .orderBy("linkVersion", "desc")
    .forUpdate()
    .first("linkVersion");
  const generated = newPublicLinkToken();
  const linkVersion = (previous?.linkVersion ?? 0) + 1;
  await trx("invoicePublicLinks").insert({
    id: randomUUID(),
    workspaceId,
    invoiceId,
    linkVersion,
    tokenHash: generated.tokenHash,
    encryptedToken: generated.encryptedToken,
  });
  return { state: "created" as const, token: generated.token, linkVersion };
}

export async function revokeInvoicePublicLinkInTransaction(
  trx: Knex.Transaction,
  workspaceId: string,
  invoiceId: string,
) {
  if (!await trx("workspaces").where({ id: workspaceId }).forUpdate().first("id")) {
    throw new AuthorizationAccessError();
  }
  const issuance = await trx("invoiceIssuances")
    .where({ workspaceId, invoiceId })
    .first("invoiceId");
  if (!issuance) return false;
  const updated = await trx("invoicePublicLinks")
    .where({ workspaceId, invoiceId })
    .whereNull("revokedAt")
    .update({ revokedAt: trx.fn.now(), encryptedToken: null });
  return updated > 0;
}

export async function revokeInvoicePublicLink(
  db: Knex,
  identity: WorkspaceIdentity,
  enabled: readonly PermissionId[],
  raw: unknown,
) {
  const input = invoiceIssuanceReviewQuerySchema.parse(raw);
  if (input.workspaceId !== identity.workspaceId) throw new AuthorizationAccessError();
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    requireRead(context, input.invoiceId);
    if (!mayIssue(context, input.invoiceId)) throw new AuthorizationAccessError();
    const issuance = await trx<IssuanceRow>("invoiceIssuances")
      .where({ workspaceId: context.workspaceId, invoiceId: input.invoiceId })
      .first("invoiceId");
    if (!issuance) throw new AuthorizationAccessError();
    return { revoked: await revokeInvoicePublicLinkInTransaction(trx, context.workspaceId, input.invoiceId) };
  });
}

export async function readPublicInvoice(
  db: Knex,
  token: string,
  requesterKey: string,
  allowed?: FeatureFlagCheck,
): Promise<{ state: "ready"; value: PublicInvoiceReady } | PublicInvoiceInactive> {
  return withPublicInvoice(db, token, requesterKey, async (trx, _issuance, link, now, _snapshot, response) => {
    await trx("invoicePublicLinks").where({ id: link.id }).update({
      viewCount: trx.raw('"viewCount" + 1'),
      firstViewedAt: trx.raw('COALESCE("firstViewedAt", ?)', [now]),
      lastViewedAt: now,
    });
    return response;
  }, allowed);
}

export async function respondToPublicInvoice(
  db: Knex,
  token: string,
  requesterKey: string,
  raw: unknown,
  allowed?: FeatureFlagCheck,
) {
  const input = invoiceCustomerDecisionRequestSchema.parse(raw);
  return withPublicInvoice(db, token, requesterKey, async (trx, issuance, link, now, _snapshot, response) => {
    const customerResponse = await recordInvoiceResponseInTransaction(
      trx, issuance.workspaceId, link.invoiceId, issuance.snapshotHash, input,
      { source: "customer", linkId: link.id, actorId: null, actorName: null }, now,
    );
    const { paymentLink, ...content } = response.paper.content;
    const { squarePaymentUrl, squarePaymentPending, ...rest } = response;
    return publicInvoiceReadSchema.parse({
      ...rest,
      customerResponse,
      ...(input.decision !== "declined" && squarePaymentUrl && { squarePaymentUrl }),
      ...(input.decision !== "declined" && squarePaymentPending && { squarePaymentPending }),
      paper: {
        ...response.paper,
        content: input.decision === "declined" ? content : { ...content, ...(paymentLink === undefined ? {} : { paymentLink }) },
      },
    });
  }, allowed, true);
}

export async function readPublicInvoiceLogo(
  db: Knex,
  storage: StorageAdapter,
  token: string,
  requesterKey: string,
  allowed?: FeatureFlagCheck,
) {
  return withPublicInvoice(db, token, requesterKey, async (trx, issuance, _link, _now, snapshot) => {
    const path = snapshot.content.business.logoPath;
    const file = path && await invoiceLogoFile(trx, issuance.workspaceId, path, true);
    if (!file) return { state: "unavailable" as const };
    const encrypted = await storage.get(file.storageKey);
    return {
      state: "ready" as const,
      image: decryptFile({
        ...deserializeDekEnvelope(Buffer.from(file.encryptedDekB64, "base64")),
        ...deserializeFileCiphertext(encrypted),
      }).plaintext,
    };
  }, allowed).then(result => result.state !== "ready"
    ? result
    : result.value);
}
