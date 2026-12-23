import type { Knex } from 'knex';
import { aiEstimateDraftInputs, type AIReadAuthority, type PermissionId } from '@salesmora/contracts';
import { resolveAuthorizedCollectionScope } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceRead } from '../authorization/store';
import { isFeatureFlagEnabled } from '../feature-flags';
import { squareEstimateCheckouts, squareEstimateDepositUnresolved } from '../integrations/square-checkout-store';
import { readEstimateDecisionReviewInTransaction } from './decisions';
import { loadEstimateLifecycleContext, loadEstimateRevisionSharingReview } from './drafts';
import { scopedEstimateQuery } from './read';
import { readEstimateSharingReviewInTransaction } from './sharing';

const effects = {
  share: 'Sending freezes the estimate revision, creates a public link, and queues customer email.',
  publish: 'Publishing freezes the estimate revision and creates a public link.',
  resend: 'Resending queues another email for the existing shared revision.',
  record_decision: 'Recording a customer decision can stop pending delivery, notify staff, and affect conversion eligibility.',
  correct_decision: 'Correcting a customer decision adds a decision to the audit history and can notify staff or affect conversion eligibility.',
  void: 'Voiding withdraws this revision, revokes its public link, and stops pending delivery.',
};

export function reviewAIEstimateAction(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  const { estimateNumber, revision, action } = aiEstimateDraftInputs.review_estimate_action.parse(raw);
  const grant = authority.grants['estimates.action.handoff'];
  const signedRead = authority.grants['estimates.read'];
  if (!grant || !signedRead) throw new AuthorizationAccessError();

  return withCurrentWorkspaceRead(db, { workspaceId: authority.workspace, userId: authority.sub }, enabled, async (trx, context) => {
    const current = resolveAuthorizedCollectionScope(context, 'estimates.read');
    if (!current.allowed || (current.scope !== 'workspace' && current.scope !== 'assigned_job'))
      throw new AuthorizationAccessError();
    const scope = grant === 'assigned_job' || signedRead === 'assigned_job' ? 'assigned_job' : current.scope;
    if (scope === 'assigned_job' && !resolveAuthorizedCollectionScope(context, 'jobs.read').allowed)
      throw new AuthorizationAccessError();

    const match = await scopedEstimateQuery(trx, context, scope)
      .where({ 'e.estimateNumber': Number(estimateNumber.slice(4)), 'e.revision': revision })
      .whereNull('e.archivedAt').first<{ id: string; validUntil: string | null }>(
        'e.id', trx.raw(`to_char(e."validUntil", 'YYYY-MM-DD') as "validUntil"`),
      );
    if (!match) throw new AuthorizationAccessError();
    const { id, validUntil } = match;
    const base = { action, id, revision, validUntil, currency: 'USD' as const, effect: effects[action], path: `/estimates/${id}` };

    if (action === 'void') {
      const { row, status, canVoid } = await loadEstimateLifecycleContext(trx, context, id);
      if (!canVoid || row.archivedAt || (status !== 'sent' && status !== 'published') ||
          await trx(squareEstimateCheckouts).where({ workspaceId: context.workspaceId, estimateId: id, publishStarted: true }).first('estimateId'))
        throw new AuthorizationAccessError();
      return { ...base, number: `EST-${String(row.estimateNumber).padStart(4, '0')}`, status, version: row.version,
        totalCents: row.totalCents === null ? null : Number(row.totalCents) };
    }
    if (action === 'record_decision' || action === 'correct_decision') {
      const { estimate, canDecide, canCorrectDecision } = await readEstimateDecisionReviewInTransaction(trx, context, id);
      const { number, status, version, totalCents, archived, decision } = estimate;
      const eligible = action === 'record_decision' ? !decision && (status === 'sent' || status === 'published')
        : canCorrectDecision && decision && (status === 'accepted' || status === 'declined');
      if (!canDecide || archived || !eligible) throw new AuthorizationAccessError();
      return { ...base, number, status, version, totalCents };
    }

    if (!await isFeatureFlagEnabled(trx, 'estimate.sharing.enabled', context.workspaceId))
      throw new AuthorizationAccessError();
    const review = await readEstimateSharingReviewInTransaction(trx, context, id);
    const { estimate: { number, status, version, archived }, delivery, paper, draftPaper } = review;
    if (!review.canSend || archived) throw new AuthorizationAccessError();
    if (action === 'resend') {
      const queued = await trx('estimate_deliveries')
        .where({ workspaceId: context.workspaceId, estimateId: id, status: 'queued' }).first('id');
      if (status !== 'sent' || delivery.link.state !== 'active' || delivery.email.state === 'not-sent' || queued || !paper)
        throw new AuthorizationAccessError();
      return { ...base, number, status, version, totalCents: paper.amounts.totalCents };
    }

    if (status !== 'draft' || !draftPaper || paper) throw new AuthorizationAccessError();
    const source = review.revision && await loadEstimateRevisionSharingReview(trx, context, id);
    if (source && await squareEstimateDepositUnresolved(trx, context.workspaceId, source.sourceEstimateId))
      throw new AuthorizationAccessError();
    const effect = review.estimate.values.squareDepositRevision
      ? `${base.effect} This draft has a Square deposit to review in SalesMora.`
      : base.effect;
    return { ...base, effect, number, status, version, totalCents: draftPaper.amounts.totalCents,
      ...(source ? { replacesRevision: source.sourceRevision } : {}) };
  });
}
