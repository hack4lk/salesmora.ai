import { enqueueCaptureAccessCheck } from '../lead-capture/capacity';
import { workspaceEntitlements } from './entitlements';
import {workspaceSeatUsage} from './entitlements';
import { randomUUID } from 'node:crypto';
import { billingCheckoutRequestSchema, type PaidWorkspacePlanId } from '@salesmora/contracts';
import type { Knex } from 'knex';
import { loadWorkspaceAuthorization } from '../authorization/store';
import { authorize } from '@salesmora/domain';
import { getWorkspacePlan } from '@salesmora/domain';
import { paidPlanForStripePrice, stripeBilling, stripeLiveMode, stripeObjectMatchesEnvironment, type Stripe } from './stripe';
import { lockWorkspaceBilling } from './checkout';
import { initialRecoveryGraceUntil, maximumRecoveryGraceUntil } from './recovery-grace';
const supported = new Set(['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','customer.subscription.pending_update_applied','customer.subscription.pending_update_expired','invoice.paid','invoice.payment_failed','invoice.payment_action_required']);
export async function recordBillingEvent(db: Knex, event: Stripe.Event) {
  if (!stripeObjectMatchesEnvironment(event) || event.account) throw Error('Unexpected event scope.');
  if (!supported.has(event.type)) return;
  const objectId = 'id' in event.data.object ? event.data.object.id : undefined;
  const prefix = event.type.startsWith('checkout.') ? (stripeLiveMode() ? 'cs_live_' : 'cs_test_') :
    event.type.startsWith('customer.subscription.') ? 'sub_' : 'in_';
  if (!objectId || !objectId.startsWith(prefix)) throw Error('Invalid event object.');
  await db('billingWebhookEvents').insert({id:event.id,type:event.type,objectId}).onConflict('id').ignore();
}
const objectId = (value: string | {id:string} | null | undefined) => typeof value === 'string' ? value : value?.id;

/** Associate an event only after the processor resolves it through a local billing mapping. */
export async function associateBillingEvent(db: Knex, eventId: string, workspaceId: string) {
  const existing = await db('billingWebhookEvents').where({ id: eventId })
    .first<{ workspaceId: string | null; processedAt: Date | null }>('workspaceId', 'processedAt');
  if (!existing) throw Error('Billing webhook event not found.');
  if (existing.workspaceId === workspaceId) return;
  if (existing.workspaceId !== null || existing.processedAt) {
    throw Error('Billing webhook event cannot be associated with this workspace.');
  }

  await db('billingWebhookEvents').where({ id: eventId }).whereNull('workspaceId').whereNull('processedAt')
    .update({ workspaceId });
  const linked = await db('billingWebhookEvents').where({ id: eventId })
    .first<{ workspaceId: string | null }>('workspaceId');
  if (linked?.workspaceId !== workspaceId) {
    throw Error('Billing webhook workspace mapping changed.');
  }
}

/** Lock before fetching provider state: delayed events cannot apply an older snapshot. */
export async function reconcileWorkspaceSubscription(db: Knex, workspaceId: string, provider?: Stripe) {
  const stripe = provider ?? stripeBilling();
  const reconcile = async (trx: Knex.Transaction) => {
    await lockWorkspaceBilling(trx,workspaceId);
    if (!await trx('workspaces').where({id:workspaceId}).whereNull('deletionRequestedAt').forUpdate().first('id')) return;
    const row = await trx('workspaceSubscriptions').where({workspaceId}).forUpdate().first();
    if (!row) return;
    let subscriptionId = row.subscriptionId as string | null;
    let confirmedAttempt: {id:string; plan:PaidWorkspacePlanId; priceId:string} | undefined;
    if (!subscriptionId) {
      const attempt = await trx('billingCheckoutAttempts').where({workspaceId}).whereNotNull('sessionId').whereIn('status',['open','complete']).orderBy('createdAt','desc').first();
      if (!attempt) { await trx('workspaceSubscriptions').where({workspaceId}).update({updatedAt:trx.fn.now()}); return; }
      const session = await stripe.checkout.sessions.retrieve(attempt.sessionId);
      if (!stripeObjectMatchesEnvironment(session) || session.mode !== 'subscription' || objectId(session.customer) !== row.customerId || session.client_reference_id !== workspaceId || session.metadata?.workspaceId !== workspaceId) throw Error('Checkout mapping mismatch.');
      if (session.status === 'expired') { await trx('billingCheckoutAttempts').where({id:attempt.id}).update({status:'expired'}); return; }
      if (session.status !== 'complete' || session.payment_status !== 'paid') { await trx('workspaceSubscriptions').where({workspaceId}).update({updatedAt:trx.fn.now()}); return; }
      subscriptionId = objectId(session.subscription) ?? null;
      if (!subscriptionId || row.intendedPlan !== attempt.plan) throw Error('Subscription mapping mismatch.');
      confirmedAttempt = attempt;
    }
    if (!subscriptionId) return;
    const sub = await stripe.subscriptions.retrieve(subscriptionId,{expand:['latest_invoice']});
    if (!stripeObjectMatchesEnvironment(sub) || objectId(sub.customer) !== row.customerId || sub.metadata.workspaceId !== workspaceId || sub.items.data.length !== 1 || sub.items.data[0].quantity !== 1) throw Error('Subscription scope mismatch.');
    const item = sub.items.data[0];
    const plan = paidPlanForStripePrice(item.price.id);
    if (!plan || item.price.currency !== 'usd' || item.price.unit_amount !== getWorkspacePlan(plan).monthlyPriceCents || item.price.recurring?.interval !== 'month' || item.price.recurring.interval_count !== 1) throw Error('Unrecognized subscription price.');
    if (confirmedAttempt && (confirmedAttempt.plan !== plan || confirmedAttempt.priceId !== item.price.id)) throw Error('Paid intent mismatch.');
    const invoice = typeof sub.latest_invoice === 'object' && sub.latest_invoice ? sub.latest_invoice : null;
    if (invoice && !stripeObjectMatchesEnvironment(invoice)) throw Error('Invoice scope mismatch.');
    const paid = sub.status === 'active' && invoice?.status === 'paid';
    // Grace starts from the authoritative failed-renewal invoice, never from event delivery time.
    let recoveryUntil = sub.status === 'past_due' && invoice
      ? initialRecoveryGraceUntil(new Date(invoice.created * 1000))
      : null;
    if (recoveryUntil && invoice) {
      const extension = await trx('billingRecoveryGraceExtensions')
        .where({ workspaceId, invoiceId: invoice.id })
        .where('invoiceCreatedAt', new Date(invoice.created * 1000))
        .max('extendedUntil as extendedUntil')
        .first<{ extendedUntil: Date | string | null }>();
      if (extension?.extendedUntil) {
        const maximum = maximumRecoveryGraceUntil(new Date(invoice.created * 1000));
        const extendedUntil = new Date(extension.extendedUntil);
        if (extendedUntil > maximum) throw Error('Stored recovery grace extension exceeds its invoice limit.');
        if (extendedUntil > recoveryUntil) recoveryUntil = extendedUntil;
      }
    }
    const grace = recoveryUntil !== null && recoveryUntil.getTime()>Date.now() && row.subscriptionId !== null;
    const pendingPaid = sub.status === 'active' && row.paidThrough && new Date(row.paidThrough).getTime()>Date.now();
    const effectivePlan = paid || grace ? plan : pendingPaid ? row.plan : 'free';
    const previousEnd = row.status === 'past_due' ? row.recoveryUntil : row.paidThrough;
    if (paid && previousEnd && new Date(previousEnd) <= new Date()) {
      const previousAccess = await workspaceEntitlements(trx, workspaceId);
      await enqueueCaptureAccessCheck(trx, workspaceId, previousAccess.plan.id, new Date(previousEnd));
    }
    await trx('workspaceSubscriptions').where({workspaceId}).update({subscriptionId:sub.id,plan:effectivePlan,status:sub.status,priceId:item.price.id,cancelAtPeriodEnd:sub.cancel_at_period_end,paidThrough:paid ? new Date(item.current_period_end*1000) : row.paidThrough,recoveryUntil,updatedAt:trx.fn.now()});
    if (row.plan !== effectivePlan || row.status !== sub.status || row.subscriptionId !== sub.id ||
      new Date(row.recoveryUntil ?? 0).getTime() !== new Date(recoveryUntil ?? 0).getTime()) {
      const entitlement = await workspaceEntitlements(trx, workspaceId);
      await enqueueCaptureAccessCheck(trx, workspaceId, entitlement.plan.id, entitlement.now);
    }
    // Resolve durable intents after verified provider transitions, including expired upgrades.
    const changes = await trx('billingPlanChanges').where({workspaceId}).whereIn('state',['applying','payment','scheduled']);
    for(const change of changes) {
      if(change.kind==='checkout' && paid && change.targetPlan===plan) await trx('billingPlanChanges').where({id:change.id}).update({state:'complete'});
      if(change.kind==='upgrade' && paid && change.targetPlan===plan) await trx('billingPlanChanges').where({id:change.id}).update({state:'complete'});
      if(change.kind==='upgrade' && change.state==='payment' && !sub.pending_update && invoice?.status==='void' && change.targetPlan!==plan) await trx('billingPlanChanges').where({id:change.id}).update({state:'expired'});
      if(change.state==='scheduled' && change.basis?.end*1000<=Date.now()) {
        if(change.kind==='free' && sub.status==='canceled') await trx('billingPlanChanges').where({id:change.id}).update({state:'complete'});
        if(change.kind==='downgrade' && change.targetPlan===plan && paid && objectId(sub.schedule)===change.scheduleId) {
          // The target phase has started; release our schedule so subsequent changes remain possible.
          await stripe.subscriptionSchedules.release(change.scheduleId,{preserve_cancel_date:false},{idempotencyKey:`salesmora-release-${change.id}`});
          await trx('billingPlanChanges').where({id:change.id}).update({state:'complete'});
        }
      }
    }
    if (confirmedAttempt) await trx('billingCheckoutAttempts').where({id:confirmedAttempt.id}).update({status:'complete'});
    if (paid && Array.isArray(row.pendingInvitations) && row.pendingInvitations.length) {
      const owner = await trx('workspaces').where({id:workspaceId}).first('ownerId');
      const invitations = row.pendingInvitations as {email:string;role:'admin'|'office'|'field'}[];
      const seats = await workspaceSeatUsage(trx,workspaceId,new Date());
      const context = await loadWorkspaceAuthorization(trx,{userId:owner.ownerId,workspaceId},['team.invite']);
      const allowed = invitations.every(invite => authorize(context,{permission:'team.invite',targetRole:invite.role}).allowed);
      const capacity = seats<=getWorkspacePlan(plan).limits.teammates;
      // A changed invitation policy/capacity must not roll back a verified paid entitlement.
      if (allowed && capacity) {
        const user = await trx('users').where({id:owner.ownerId}).first('emailVerified');
        await trx('workspaceInvitations').insert(invitations.map(invite => ({...invite,id:randomUUID(),workspaceId,inviterId:owner.ownerId,status:user.emailVerified?'queued':'pending_verification'}))).onConflict(['workspaceId','email']).ignore();
        await trx('workspaceSubscriptions').where({workspaceId}).update({pendingInvitations:JSON.stringify([])});
      }

    }
    if (row.plan !== effectivePlan || row.status !== sub.status || row.subscriptionId !== sub.id) await trx('billingAudit').insert({workspaceId,action:'subscription.reconciled',details:JSON.stringify({plan:effectivePlan,status:sub.status,subscriptionId:sub.id})});
  };
  if (db.isTransaction) await reconcile(db as Knex.Transaction);
  else await db.transaction(reconcile);
}

/** Durable DB inbox; retries retain only identifiers, never provider/customer payloads. */
export async function processBillingEvents(db: Knex, provider?: Stripe) {
  const stripe = provider ?? stripeBilling();
  const events = await db('billingWebhookEvents').whereNull('processedAt').where('retryAt','<=',new Date()).orderBy('receivedAt').limit(10);
  for (const event of events) {
    try {
      let workspaceId: string | undefined;
      let providerSubscriptionId: string | undefined;
      if (event.type.startsWith('checkout.')) workspaceId = (await db('billingCheckoutAttempts').where({sessionId:event.objectId}).first('workspaceId'))?.workspaceId;
      else {
        let subId = event.objectId;
        if (event.type.startsWith('invoice.')) {
          const invoice = await stripe.invoices.retrieve(event.objectId);
          if (!stripeObjectMatchesEnvironment(invoice)) throw Error('Invoice scope mismatch.');
          subId = objectId(invoice.parent?.subscription_details?.subscription);
        }
        providerSubscriptionId = subId;
        if (subId) workspaceId = (await db('workspaceSubscriptions').where({subscriptionId:subId}).first('workspaceId'))?.workspaceId;
      }
      if (!workspaceId) {
        // The same Stripe account can also contain other projects.
        // Use provider metadata only to locate an existing local mapping, never to grant access.
        const source = event.type.startsWith('checkout.')
          ? await stripe.checkout.sessions.retrieve(event.objectId)
          : providerSubscriptionId ? await stripe.subscriptions.retrieve(providerSubscriptionId) : null;
        const candidate = billingCheckoutRequestSchema.safeParse({workspaceId:source?.metadata?.workspaceId,action:'refresh'});
        const local = candidate.success ? await db('workspaceSubscriptions').where({workspaceId:candidate.data.workspaceId}).first() : null;
        if (source && !stripeObjectMatchesEnvironment(source)) throw Error('Event object scope mismatch.');
        if (!local || !source || objectId(source.customer) !== local.customerId) {
          await db('billingWebhookEvents').where({id:event.id}).whereNull('processedAt').update({processedAt:db.fn.now()});
          continue;
        }
        // Initial invoice/subscription events may precede checkout completion.
        workspaceId = local.workspaceId;
      }
      if (!workspaceId) throw Error('Workspace mapping is unavailable.');
      await associateBillingEvent(db, event.id, workspaceId);
      await reconcileWorkspaceSubscription(db,workspaceId,stripe);
      await db('billingWebhookEvents').where({id:event.id}).whereNull('processedAt').update({processedAt:db.fn.now()});
    } catch {
      const attempts = Number(event.attempts)+1;
      await db('billingWebhookEvents').where({id:event.id}).whereNull('processedAt').update({attempts,retryAt:new Date(Date.now()+Math.min(3600000,5000*2**Math.min(attempts,10)))});
    }
  }
}
