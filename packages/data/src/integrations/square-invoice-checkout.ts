import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { isFeatureFlagEnabled } from '../feature-flags';
import { workspaceEntitlements } from '../billing/entitlements';
import { verifiedEstimateFrozenSnapshot } from '../estimates/sharing-paper';
import { verifyInvoiceIssuedSnapshot } from '../invoices/issuance';
import {
  createSquareInvoiceDraft, createSquareInvoiceOrder, createSquareInvoiceRecipient, openSquareCredential, publishSquareInvoice,
  readSquareLocation, refreshSquareToken, sealSquareCredential, SquareProviderError, type SquareConfig,
} from './square';
import { squareCheckouts, squareEstimateCheckouts, squareConnection, squareConnections } from './square-checkout-store';

type Checkout = {
  workspaceId: string; snapshotHash: string; connectionRevision: string; merchantId: string; locationId: string;
  customerId: string | null; orderId: string | null; squareInvoiceId: string | null; squareVersion: number | null;
  publishStarted: boolean; status: 'queued'; attempts: number;
};

type CheckoutKind = 'invoice' | 'estimate';

function ready(db: Knex, table: string) {
  const query = db<Checkout>(table).where({ status: 'queued' }).where('availableAt', '<=', db.fn.now());
  const workspaceId = process.env.SQUARE_CHECKOUT_TEST_WORKSPACE_ID;
  return workspaceId ? query.where({ workspaceId }) : query;
}

async function payable(trx: Knex.Transaction, kind: CheckoutKind, workspaceId: string, documentId: string) {
  if (kind === 'invoice') return !await trx('invoiceVoids').where({ workspaceId, invoiceId: documentId }).first('id');
  const estimate = await trx('estimates').where({ workspaceId, id: documentId }).whereNull('archivedAt')
    .whereIn('status', ['sent', 'published', 'accepted']).first('id');
  return !!estimate && !!await trx('estimate_share_tokens').where({ workspaceId, estimateId: documentId })
    .whereNull('revokedAt').where('expiresAt', '>', trx.fn.now()).first('id');
}

async function payment(trx: Knex.Transaction, kind: CheckoutKind, row: Checkout, documentId: string) {
  const { workspaceId, snapshotHash } = row;
  if (kind === 'estimate') {
    const record = await trx('estimate_snapshots').where({ workspaceId, estimateId: documentId, contentHash: snapshotHash })
      .first<{ content: unknown }>('content');
    const snapshot = record && verifiedEstimateFrozenSnapshot(record.content, snapshotHash);
    if (!snapshot) throw new SquareProviderError(422);
    const { recipientName, recipientEmail, validUntil, number, revision } = snapshot.content;
    return { recipientName, recipientEmail, dueDate: validUntil, number,
      amount: snapshot.amounts.depositCents, title: `Deposit for estimate ${number} (revision ${revision})` };
  }
  const issued = await trx('invoiceIssuances').where({ workspaceId, invoiceId: documentId, snapshotHash })
    .first<{ snapshot: unknown; number: number }>('snapshot', 'number');
  if (!issued) throw new SquareProviderError(422);
  const snapshot = verifyInvoiceIssuedSnapshot(issued.snapshot, issued.number, snapshotHash);
  const { recipientName, recipientEmail, dueDate, number } = snapshot.content;
  return { recipientName, recipientEmail, dueDate, number, amount: snapshot.amounts.totalCents };
}

/** Commit each provider ID before proceeding. Calls use stable keys even if a process dies after Square responds. */
async function processCheckout(db: Knex, config: SquareConfig, request: typeof fetch, kind: CheckoutKind) {
  const table = kind === 'invoice' ? squareCheckouts : squareEstimateCheckouts;
  const idColumn = kind === 'invoice' ? 'invoiceId' : 'estimateId';
  const candidate = await ready(db, table).orderBy(['availableAt', 'workspaceId', idColumn])
    .first<{ workspaceId: string; documentId: string }>('workspaceId', { documentId: idColumn });
  if (!candidate) return;
  const { workspaceId, documentId } = candidate;
  const key = { workspaceId, [idColumn]: documentId };
  await db.transaction(async trx => {
    const workspace = await trx('workspaces').where({ id: workspaceId }).whereNull('deletionRequestedAt')
      .whereNull('suspendedAt').forUpdate().first('id');
    const row = await ready(trx, table).where(key).forUpdate().first();
    if (!row) return;
    const update = (value: object) => trx(table).where(key).update(value);
    if (!workspace || !await payable(trx, kind, workspaceId, documentId) ||
      (await workspaceEntitlements(trx, workspaceId)).plan.id === 'free' ||
      !await isFeatureFlagEnabled(trx, kind === 'invoice' ? 'invoice.sharing.enabled' : 'estimate.sharing.enabled', workspaceId)) {
      await update({ status: 'cancelled' });
      return;
    }
    const connection = await squareConnection(trx, workspaceId);
    if (!connection?.checkoutAuthorized || connection.revision !== row.connectionRevision ||
      connection.merchantId !== row.merchantId || connection.locationId !== row.locationId) {
      await update({ status: 'failed' });
      return;
    }
    try {
      const { recipientName, recipientEmail, dueDate, number, amount, title } = await payment(trx, kind, row, documentId);
      if (!recipientEmail || !dueDate || amount < 1) throw new SquareProviderError(422);
      const credential = openSquareCredential(config, workspaceId, connection.credential);
      if (credential.merchantId !== row.merchantId) throw new SquareProviderError(403);
      if (credential.expiresAt <= Date.now() + 60_000) {
        const refreshed = await refreshSquareToken(config, credential.refreshToken, request);
        if (refreshed.merchantId !== row.merchantId || refreshed.expiresAt <= Date.now() + 60_000) throw new SquareProviderError(401);
        await trx(squareConnections).where({ workspaceId, revision: connection.revision })
          .update({ credential: sealSquareCredential(config, workspaceId, refreshed) });
        return;
      }
      const idempotencyKey = (step: string) =>
        createHash('sha256').update(JSON.stringify(kind === 'invoice' ? [workspaceId, documentId, row.snapshotHash, step] : [kind, workspaceId, documentId, row.snapshotHash, step])).digest('hex').slice(0, 40);
      const { locationId, customerId, orderId, squareInvoiceId, squareVersion } = row;
      if (!customerId) {
        await readSquareLocation(config, credential, locationId, request);
        await update({ customerId: await createSquareInvoiceRecipient(config, credential, idempotencyKey('customer'),
          { name: recipientName, email: recipientEmail }, request), attempts: 0 });
      } else if (!orderId) {
        await update({ orderId: await createSquareInvoiceOrder(config, credential, idempotencyKey('order'),
          { locationId, customerId, number, amount, title }, request), attempts: 0 });
      } else if (!squareInvoiceId || squareVersion === null) {
        const draft = await createSquareInvoiceDraft(config, credential, idempotencyKey('invoice'),
          { locationId, customerId, orderId, number, dueDate, title }, request);
        await update({ squareInvoiceId: draft.id, squareVersion: draft.version, attempts: 0 });
      } else if (!row.publishStarted) {
        // A subsequent transaction may publish, even if it loses the HTTP response.
        await update({ publishStarted: true, attempts: 0 });
      } else {
        const paymentUrl = await publishSquareInvoice(config, credential, idempotencyKey('publish'),
          { id: squareInvoiceId, version: squareVersion, locationId, orderId, amount }, request);
        await update({ status: 'ready', paymentUrl, attempts: 0 });
      }
    } catch (error) {
      const attempts = row.attempts + 1;
      const status = error instanceof SquareProviderError ? error.status : undefined;
      if (attempts >= 5 || (status !== undefined && status !== 429 && status < 500)) {
        await update({ status: 'failed', attempts });
      } else {
        await update({ attempts, availableAt: new Date(Date.now() + 30_000 * 2 ** (attempts - 1)) });
      }
    }
  });
}

export function processSquareInvoiceCheckout(db: Knex, config: SquareConfig, request: typeof fetch = fetch) {
  return processCheckout(db, config, request, 'invoice');
}

export function processSquareEstimateCheckout(db: Knex, config: SquareConfig, request: typeof fetch = fetch) {
  return processCheckout(db, config, request, 'estimate');
}
