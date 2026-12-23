import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import {
  quickBooksInvoiceExportCommandSchema, quickBooksInvoiceExportQuerySchema, quickBooksSettingsCommandSchema,
  type AuthorizationContext, type PermissionId,
} from '@salesmora/contracts';
import { authorize } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withWorkspaceAuthorization, type WorkspaceIdentity } from '../authorization/store';
import { workspaceEntitlements } from '../billing/entitlements';
import { InvoiceDraftConflictError, InvoiceDraftValidationError } from './drafts';
import { verifyInvoiceIssuedSnapshot } from './issuance';
import { currentInvoicePayment } from './payments';
import { quickBooksInvoiceCsv } from './quickbooks-csv';

export async function quickBooksReleased(trx: Knex.Transaction, workspaceId: string, planId: string) {
  if (process.env.QUICKBOOKS_EXPORT_ENABLED !== 'true') return false;
  // Review and download use the current flag decision inside the workspace transaction.
  const { rows } = await trx.raw<{ rows: { enabled: boolean }[] }>(
    'SELECT public.is_salesmora_feature_enabled(?, ?, ?) AS enabled',
    ['integrations.quickbooks.enabled', planId, workspaceId],
  );
  return rows[0]?.enabled === true;
}

export async function quickBooksSettings(trx: Knex.Transaction, workspaceId: string) {
  return trx('workspaceQuickBooksSettings').where({ workspaceId }).first<{ enabled: boolean }>('enabled');
}

/** Saved state used by the Integrations catalog and status-only readers. */
export async function readQuickBooksSetupInTransaction(trx: Knex.Transaction, workspaceId: string, planId: string) {
  const released = await quickBooksReleased(trx, workspaceId, planId);
  const enabled = process.env.QUICKBOOKS_EXPORT_ENABLED === 'true' &&
    (await quickBooksSettings(trx, workspaceId))?.enabled === true;
  const status: 'coming-soon' | 'enabled' | 'disabled' = !released && (planId !== 'free' || !enabled)
    ? 'coming-soon'
    : enabled ? 'enabled' : 'disabled';
  return { status, hasConfiguration: enabled };
}

export async function changeQuickBooksSettings(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = quickBooksSettingsCommandSchema.parse(raw);
  await withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    if (!authorize(context, { permission: 'integrations.manage' }).allowed) throw new AuthorizationAccessError();
    const workspaceId = context.workspaceId;
    if (input.type === 'disable') {
      await trx('workspaceQuickBooksSettings').where({ workspaceId }).update({ enabled: false, updatedAt: trx.fn.now() });
      return;
    }
    const { plan } = await workspaceEntitlements(trx, workspaceId);
    if (plan.id === 'free' || !await quickBooksReleased(trx, workspaceId, plan.id)) throw new AuthorizationAccessError();
    await trx('workspaceQuickBooksSettings').insert({ workspaceId, enabled: true })
      .onConflict('workspaceId').merge({ enabled: true, updatedAt: trx.fn.now() });
  });
}

export async function mayDownloadQuickBooks(trx: Knex.Transaction, context: AuthorizationContext, invoiceId: string) {
  const resource = { kind: 'invoice' as const, id: invoiceId, workspaceId: context.workspaceId };
  if (!authorize(context, { permission: 'invoices.read', resource }).allowed ||
      !authorize(context, { permission: 'invoices.export', resource }).allowed) return false;
  const { plan } = await workspaceEntitlements(trx, context.workspaceId);
  return plan.id !== 'free' && await quickBooksReleased(trx, context.workspaceId, plan.id) &&
    (await quickBooksSettings(trx, context.workspaceId))?.enabled === true;
}

type ExportQuery = ReturnType<typeof quickBooksInvoiceExportQuerySchema.parse>;

async function prepare(trx: Knex.Transaction, context: AuthorizationContext, input: ExportQuery) {
  if (input.workspaceId !== context.workspaceId || !await mayDownloadQuickBooks(trx, context, input.invoiceId)) {
    throw new AuthorizationAccessError();
  }
  const selector = { workspaceId: context.workspaceId, invoiceId: input.invoiceId };
  const issuance = await trx('invoiceIssuances').where(selector)
    .first<{ snapshot: unknown; number: number; snapshotHash: string }>('snapshot', 'number', 'snapshotHash');
  if (!issuance) throw new AuthorizationAccessError();
  if (issuance.snapshotHash !== input.snapshotHash) throw new InvoiceDraftConflictError();
  const snapshot = verifyInvoiceIssuedSnapshot(issuance.snapshot, issuance.number, issuance.snapshotHash);
  if (await trx('invoiceVoids').where(selector).first('id') ||
      await currentInvoicePayment(trx, context.workspaceId, input.invoiceId, snapshot.amounts.totalCents)) {
    throw new InvoiceDraftValidationError('QuickBooks CSV export is available only for unpaid, non-void invoices.');
  }
  const csv = quickBooksInvoiceCsv(snapshot);
  const generatedBefore = !!await trx('invoiceQuickBooksExports').where(selector).first('id');
  return { csv, generatedBefore, filename: `quickbooks-${snapshot.content.number}.csv` };
}

export async function previewQuickBooksInvoiceExport(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = quickBooksInvoiceExportQuerySchema.parse(raw);
  return withWorkspaceAuthorization(db, identity, enabled, false, async (trx, context) => {
    const { generatedBefore } = await prepare(trx, context, input);
    return { generatedBefore };
  });
}

export async function generateQuickBooksInvoiceExport(db: Knex, identity: WorkspaceIdentity, enabled: readonly PermissionId[], raw: unknown) {
  const input = quickBooksInvoiceExportCommandSchema.parse(raw);
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const prepared = await prepare(trx, context, input);
    if (prepared.generatedBefore && !input.allowRepeat) throw new InvoiceDraftConflictError();
    await trx('invoiceQuickBooksExports').insert({
      id: randomUUID(), workspaceId: context.workspaceId, invoiceId: input.invoiceId, actorId: context.userId,
    });
    return { csv: prepared.csv, filename: prepared.filename };
  });
}
