import type { Knex } from 'knex';
import {
  aiChangeOrderCreateInput, aiChangeOrderEstimateInput, aiChangeOrderHandoffInput, aiChangeOrderInput,
  aiChangeOrderUpdateInput, aiInvoiceChangeOrderInput, type AIEstimateDraftGrants, type AIReadAuthority,
  type AuthorizationContext, type PermissionId,
} from '@salesmora/contracts';
import { aiEstimateDraftGrants, resolveAuthorizedCollectionScope } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, withCurrentWorkspaceRead } from '../authorization/store';
import { invoiceAssistantWorkspaceAllowed } from '../invoices/assistant-workspace';
import { readInvoiceChangeOrderBillingReview } from '../invoices/change-order-billing';
import { findDraft, requireCurrentContext, requireInvoiceRead } from '../invoices/drafts';
import {
  createEstimateChangeOrderDraft, EstimateChangeOrderOpenError, readEstimateChangeOrderContext,
  updateEstimateChangeOrderDraftFields,
} from './change-order-drafts';
import type { EstimateChangeOrderReceipt } from './change-order-context';
import { readEstimateChangeOrderList } from './change-order-list';
import { readEstimateChangeOrderReview } from './change-order-sharing';
import { scopedEstimateQuery } from './read';

type EstimateGrant = Extract<keyof AIEstimateDraftGrants, `estimates.changeOrders.${string}`>;
type EstimateRef = ReturnType<typeof aiChangeOrderEstimateInput.parse>;
const identityFor = (authority: AIReadAuthority) => ({ userId: authority.sub, workspaceId: authority.workspace });
const estimatePath = (id: string) => `/estimates/${id}`;
const orderPath = (estimateId: string, orderId: string) => `${estimatePath(estimateId)}/change-orders/${orderId}`;

function scopedChangeOrderEstimates(trx: Knex.Transaction, context: AuthorizationContext, authority: AIReadAuthority, grant: EstimateGrant) {
  const signedRead = authority.grants['estimates.read'];
  const signed = authority.grants[grant];
  const current = aiEstimateDraftGrants(context)[grant];
  if (!signed || !signedRead || !current) throw new AuthorizationAccessError();
  const assigned = [signedRead, signed, current].includes('assigned_job');
  if (assigned && !resolveAuthorizedCollectionScope(context, 'jobs.read').allowed) throw new AuthorizationAccessError();
  return scopedEstimateQuery(trx, context, assigned ? 'assigned_job' : 'workspace');
}

async function resolveEstimate(trx: Knex.Transaction, context: AuthorizationContext, authority: AIReadAuthority,
  grant: EstimateGrant, ref: EstimateRef) {
  const match = await scopedChangeOrderEstimates(trx, context, authority, grant)
    .where({ 'e.estimateNumber': Number(ref.estimateNumber.slice(4)), 'e.revision': ref.revision, 'e.status': 'accepted' })
    .first<{ id: string }>('e.id');
  if (!match) throw new AuthorizationAccessError();
  return match.id;
}

function draftSummary(order: Extract<Awaited<ReturnType<typeof readEstimateChangeOrderReview>>, { state: 'draft' }>) {
  const { basis, title, reason, scope, validUntil, lines } = order.draft;
  const { pricing } = order;
  return {
    draft: { basis, title, reason, scope, validUntil, lines },
    pricing: pricing.state === 'ready'
      ? { state: pricing.state, beforeCents: pricing.before.totalCents, deltaCents: pricing.deltaCents, proposedTotalCents: pricing.after.totalCents }
      : pricing,
  };
}

export function listAIEstimateChangeOrders(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const ref = aiChangeOrderEstimateInput.parse(raw);
  const identity = identityFor(authority);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const estimateId = await resolveEstimate(trx, context, authority, 'estimates.changeOrders.detail', ref);
    const { agreement, editor } = await readEstimateChangeOrderContext(trx, identity, enabled, estimateId);
    const { orders, canCreate, ...totals } = await readEstimateChangeOrderList(trx, identity, enabled, estimateId);
    return {
      estimateNumber: editor.estimateNumber, revision: ref.revision, currency: 'USD', ...totals,
      basis: agreement.basis, agreedItems: agreement.items, canCreateInSalesMora: canCreate,
      totalOrders: orders.length, orders: orders.slice(0, 25).map(order => ({ ...order, path: orderPath(estimateId, order.id) })),
      path: estimatePath(estimateId),
    };
  });
}

export function readAIChangeOrder(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const ref = aiChangeOrderInput.parse(raw);
  const identity = identityFor(authority);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const estimateId = await resolveEstimate(trx, context, authority, 'estimates.changeOrders.detail', ref);
    const order = await readEstimateChangeOrderReview(trx, identity, enabled, estimateId, ref.orderId);
    const base = { id: order.id, number: order.number, status: order.status, version: order.version,
      path: orderPath(estimateId, order.id), currency: 'USD' };
    if (order.state === 'draft') return { ...base, ...draftSummary(order) };
    const { title, proposedDeltaCents, proposedTotalCents } = order.decisionReview.order;
    const { reason, scope, lines } = order.document;
    return { ...base, title, reason, scope, lines, proposedDeltaCents, proposedTotalCents, delivery: order.delivery };
  });
}

async function savedDraftResult(trx: Knex.Transaction, authority: AIReadAuthority, enabled: readonly PermissionId[],
  estimateId: string, receipt: EstimateChangeOrderReceipt) {
  const order = await readEstimateChangeOrderReview(trx, identityFor(authority), enabled, estimateId, receipt.orderId);
  return {
    state: 'saved' as const, ...receipt, currentVersion: order.version, currentStatus: order.status, currency: 'USD',
    path: orderPath(estimateId, receipt.orderId),
    ...(order.state === 'draft' && order.version === receipt.version ? draftSummary(order) : {}),
  };
}

export function createAIChangeOrderDraft(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const input = aiChangeOrderCreateInput.parse(raw);
  const identity = identityFor(authority);
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const estimateId = await resolveEstimate(trx, context, authority, 'estimates.changeOrders.create', input);
    try {
      const receipt = await createEstimateChangeOrderDraft(trx, identity, enabled, {
        workspaceId: identity.workspaceId, estimateId, submissionId: input.submissionId, draft: { ...input.draft, internalNotes: '' },
      });
      return savedDraftResult(trx, authority, enabled, estimateId, receipt);
    } catch (error) {
      if (!(error instanceof EstimateChangeOrderOpenError)) throw error;
      return { state: 'already-open' as const, ...error.order, path: orderPath(estimateId, error.order.id) };
    }
  });
}

export function updateAIChangeOrderDraft(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const input = aiChangeOrderUpdateInput.parse(raw);
  const identity = identityFor(authority);
  return withCurrentWorkspaceMutation(db, identity, enabled, async (trx, context) => {
    const estimateId = await resolveEstimate(trx, context, authority, 'estimates.changeOrders.update', input);
    const receipt = await updateEstimateChangeOrderDraftFields(trx, identity, enabled, {
      workspaceId: identity.workspaceId, estimateId, orderId: input.orderId, submissionId: input.submissionId,
      expectedVersion: input.expectedVersion, fields: input.fields,
    });
    return savedDraftResult(trx, authority, enabled, estimateId, receipt);
  });
}

export function reviewAIChangeOrderAction(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const input = aiChangeOrderHandoffInput.parse(raw);
  const identity = identityFor(authority);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    const estimateId = await resolveEstimate(trx, context, authority, 'estimates.changeOrders.handoff', input);
    const order = await readEstimateChangeOrderReview(trx, identity, enabled, estimateId, input.orderId);
    const base = { action: input.action, number: order.number, status: order.status, version: order.version,
      path: orderPath(estimateId, order.id) };
    if (input.action === 'withdraw') return { ...base, available: false, message: 'Staff withdrawal is unavailable for change orders.' };
    if (input.action === 'publish' || input.action === 'email') {
      if (order.state !== 'draft' || !order.canShare) throw new AuthorizationAccessError();
      return { ...base, available: true, path: `${base.path}?review=1`, effect: input.action === 'email'
        ? 'Review the draft and confirm publishing and emailing in SalesMora when email delivery is available.'
        : 'Review the draft and confirm publishing without emailing in SalesMora.' };
    }
    if (order.state !== 'shared' || !(input.action === 'correct_decision'
      ? order.decisionReview.canCorrectDecision : order.decisionReview.canDecide)) throw new AuthorizationAccessError();
    return { ...base, available: true, effect: 'Review and confirm the staff-recorded customer decision in SalesMora.' };
  });
}

export function readAIInvoiceChangeOrders(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { invoice } = aiInvoiceChangeOrderInput.parse(raw);
  if (authority.grants['invoices.read'] !== 'workspace' || authority.grants['invoices.changeOrders.detail'] !== 'workspace')
    throw new AuthorizationAccessError();
  const identity = identityFor(authority);
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    if (!await invoiceAssistantWorkspaceAllowed(trx, context)) throw new AuthorizationAccessError();
    const estimates = scopedChangeOrderEstimates(trx, context, authority, 'estimates.changeOrders.detail');
    const workspaceId = context.workspaceId;
    const issued = invoice.kind === 'issued' ? await trx('invoiceIssuances')
      .where({ workspaceId, number: Number(invoice.invoiceNumber.slice(4)) }).first<{ invoiceId: string }>('invoiceId') : null;
    const invoiceId = invoice.kind === 'draft' ? invoice.invoiceId : issued?.invoiceId;
    if (!invoiceId) throw new AuthorizationAccessError();
    requireInvoiceRead(context, invoiceId);
    if (invoice.kind === 'draft') {
      const draft = await findDraft(trx, workspaceId, invoiceId);
      await requireCurrentContext(trx, context, draft);
    }
    const path = `/invoices/${invoiceId}/review`;
    const binding = await trx('invoiceEstimateConversions').where({ workspaceId, invoiceId }).first<{ estimateId: string }>('estimateId');
    if (!binding) return { state: 'not-linked' as const, path };
    const source = await estimates.where('e.id', binding.estimateId).first('e.id');
    if (!source) throw new AuthorizationAccessError();
    const coverage = await readInvoiceChangeOrderBillingReview(trx, identity, enabled, { workspaceId, invoiceId });
    if (!coverage) return { state: 'not-linked' as const, path };
    const totals = {
      path, currency: 'USD', originalTotalCents: coverage.originalTotalCents,
      acceptedDeltaCents: coverage.acceptedDeltaCents, agreedTotalCents: coverage.agreedTotalCents,
      invoiceTotalCents: coverage.invoiceTotalCents,
    };
    if (coverage.kind === 'draft') return {
      ...totals, state: coverage.kind, coverageConfirmed: !!coverage.confirmation,
      orders: coverage.orders.map(order => ({ ...order, disposition: coverage.selections[order.id] ?? 'unreviewed',
        path: orderPath(binding.estimateId, order.id) })),
    };
    return {
      ...totals, state: coverage.kind,
      orders: coverage.orders.map(order => ({ ...order, path: orderPath(binding.estimateId, order.id) })),
    };
  });
}
