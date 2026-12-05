import { z } from 'zod';
import type { InvoiceIssuanceReviewPaper } from '@salesmora/contracts';
import type { Knex } from 'knex';
import { isFeatureFlagEnabled } from '../feature-flags';
import { workspaceEntitlements } from '../billing/entitlements';
import { squareCheckoutAllowedForWorkspace, squareEstimateDepositEnabled } from './square';

export const squareConnections = 'workspaceSquareConnections';
export const squareCheckouts = 'squareInvoiceCheckouts';
export const squareEstimateCheckouts = 'squareEstimateCheckouts';

export type SquareConnection = {
  workspaceId: string; revision: string; merchantId: string; merchantName: string; credential: string;
  locationId: string | null; locationName: string | null; checkoutAuthorized: boolean;
};

export function squareConnection(trx: Knex.Transaction, workspaceId: string) {
  return trx<SquareConnection>(squareConnections).where({ workspaceId }).first();
}

export async function squareCheckoutLocation(trx: Knex.Transaction, workspaceId: string, paper: InvoiceIssuanceReviewPaper | null) {
  if (!squareCheckoutAllowedForWorkspace(process.env, workspaceId) || !paper || paper.amounts.totalCents < 1 ||
    !z.email().safeParse(paper.content.recipientEmail).success) return;
  return checkoutLocation(trx, workspaceId, 'invoice.sharing.enabled');
}

export async function squareEstimateDepositLocation(trx: Knex.Transaction, workspaceId: string) {
  if (squareEstimateDepositEnabled(process.env) && squareCheckoutAllowedForWorkspace(process.env, workspaceId)) return checkoutLocation(trx, workspaceId, 'estimate.sharing.enabled');
}

async function checkoutLocation(trx: Knex.Transaction, workspaceId: string, flag: 'invoice.sharing.enabled' | 'estimate.sharing.enabled') {
  const connection = await squareConnection(trx, workspaceId);
  if (connection?.locationId && connection.checkoutAuthorized &&
    (await workspaceEntitlements(trx, workspaceId)).plan.id !== 'free' &&
    await isFeatureFlagEnabled(trx, flag, workspaceId)) {
    return { revision: connection.revision, merchantId: connection.merchantId, locationId: connection.locationId };
  }
}

/** Once publication starts a Square invoice may be payable, even if the provider timed out. */
export async function squareInvoiceMayBePayable(trx: Knex.Transaction, workspaceId: string, invoiceId: string) {
  return !!await trx(squareCheckouts).where({ workspaceId, invoiceId, publishStarted: true }).first('invoiceId');
}

export async function squareInvoiceBlocksManualPayment(trx: Knex.Transaction, workspaceId: string, invoiceId: string) {
  return !!await trx(squareCheckouts).where({ workspaceId, invoiceId })
    .where(q => q.where({ status: 'queued' }).orWhere({ publishStarted: true })).first('invoiceId');
}

export async function squareEstimateDepositUnresolved(trx: Knex.Transaction, workspaceId: string, estimateId: string) {
  return !!await trx(squareEstimateCheckouts).where({ workspaceId, estimateId })
    .where(query => query.where({ status: 'queued' }).orWhere({ publishStarted: true })).first('estimateId');
}
