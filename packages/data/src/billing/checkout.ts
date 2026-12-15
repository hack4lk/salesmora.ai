import { loadWorkspaceAuthorization } from '../authorization/store';
import { authorize } from '@salesmora/domain';
import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import Stripe from 'stripe';
import { paidWorkspacePlanIdSchema, type WorkspacePlanId } from '@salesmora/contracts';
import { workspacePlanCatalogVersion } from '@salesmora/domain';
import { stripeBilling, stripeObjectMatchesEnvironment, stripePlanPrice, verifyPlanPrice } from './stripe';

export class BillingAccessError extends Error {}
export class BillingCheckoutReconciliationError extends Error {}
export async function lockWorkspaceBilling(trx: Knex.Transaction, workspaceId: string) {
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`billing:${workspaceId}`]);
}
export async function ownerBilling(trx: Knex, userId: string, workspaceId: string) {
  const query = trx('workspaces as w').join('workspaceMemberships as m','w.id','m.workspaceId').join('users as u','u.id','m.userId').where({'w.id':workspaceId,'w.ownerId':userId,'m.userId':userId,'m.role':'owner'}).select('u.emailVerified','u.email');
  if (trx.isTransaction) query.forShare('w','m');
  const owner = await query.first();
  if (!owner) throw new BillingAccessError('Owner access required.');
  const context = await loadWorkspaceAuthorization(trx,{userId,workspaceId},['billing.manage']);
  if (!authorize(context,{permission:'billing.manage'}).allowed) throw new BillingAccessError('Billing management access required.');
  return owner;
}
export async function billingOnboarding(db: Knex, userId: string, workspaceId: string) {
  await ownerBilling(db,userId,workspaceId);
  const row = await db('workspaceSubscriptions').where({workspaceId}).first();
  if (!row) return null;
  const checkout = await db('billingCheckoutAttempts').where({workspaceId}).whereNotNull('sessionId').first('id');
  return { hasCheckout: !!checkout, intendedPlan: row.intendedPlan as WorkspacePlanId, plan: row.plan as WorkspacePlanId, status: row.status as string };
}
export async function createWorkspaceCheckout(db: Knex, userId: string, workspaceId: string, baseURL: string, retryExpired = true): Promise<{clientSecret:string}> {
  const stripe = stripeBilling();
  // Commit intent before any external creation; a crash reuses the same provider keys.
  const attemptId = await db.transaction(async trx => {
    await lockWorkspaceBilling(trx,workspaceId);
    await ownerBilling(trx,userId,workspaceId);
    const billing = await trx('workspaceSubscriptions').where({workspaceId}).forUpdate().first();
    const plan = paidWorkspacePlanIdSchema.safeParse(billing?.intendedPlan);
    if (!billing || !plan.success || billing.subscriptionId) throw Error('No initial purchase is available.');
    const existing = await trx('billingCheckoutAttempts').where({workspaceId}).whereIn('status',['creating','open','complete']).orderBy('createdAt','desc').first();
    if (existing) return existing.id as string;
    const id = randomUUID();
    await trx('billingCheckoutAttempts').insert({id,workspaceId,plan:plan.data,priceId:stripePlanPrice(plan.data)});
    if (!billing.customerId && !billing.customerCreationStartedAt) await trx('workspaceSubscriptions').where({workspaceId}).update({customerCreationStartedAt:trx.fn.now()});
    return id;
  });
  const result = await db.transaction(async trx => {
    await lockWorkspaceBilling(trx,workspaceId);
    const owner = await ownerBilling(trx,userId,workspaceId);
    const billing = await trx('workspaceSubscriptions').where({workspaceId}).forUpdate().first();
    const attempt = await trx('billingCheckoutAttempts').where({id:attemptId,workspaceId}).first();
    if (!billing || !attempt || billing.subscriptionId || billing.intendedPlan !== attempt.plan || !['creating','open','complete'].includes(attempt.status)) throw Error('Purchase state changed.');
    const price = await verifyPlanPrice(stripe,attempt.plan);
    if (price.id !== attempt.priceId) throw new BillingCheckoutReconciliationError('Checkout price requires reconciliation. Contact support.');
    let customerId = billing.customerId as string | null;
    if (!customerId) {
      // Stripe keeps idempotency keys for at least 24h. Never blindly recreate after that window.
      if (!billing.customerCreationStartedAt || Date.now()-new Date(billing.customerCreationStartedAt).getTime()>23*3600000) throw Error('Customer creation requires reconciliation.');
      const customer = await stripe.customers.create({metadata:{workspaceId},email:owner.email},{idempotencyKey:`salesmora-customer-${workspaceId}`});
      if (!stripeObjectMatchesEnvironment(customer)) throw Error('Unexpected customer mode.');
      customerId = customer.id;
      await trx('workspaceSubscriptions').where({workspaceId}).update({customerId});
    }
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted || !stripeObjectMatchesEnvironment(customer)) throw new BillingCheckoutReconciliationError('Billing customer requires reconciliation. Contact support.');
    if (customer.shipping?.address) throw new BillingCheckoutReconciliationError('Billing address requires review. Contact support.');
    if (attempt.sessionId) {
      const session = await stripe.checkout.sessions.retrieve(attempt.sessionId);
      if (!stripeObjectMatchesEnvironment(session)) throw Error('Unexpected Checkout mode.');
      if (session.status === 'open' && session.ui_mode === 'embedded_page' && session.client_secret && session.automatic_tax.enabled && session.billing_address_collection === 'required') return {clientSecret:session.client_secret};
      if (session.status === 'open') await stripe.checkout.sessions.expire(session.id);
      if (session.status === 'complete') throw Error('Payment is being confirmed.');
      await trx('billingCheckoutAttempts').where({id:attempt.id}).update({status:'expired'});
      return null;
    }
    if (Date.now()-new Date(attempt.createdAt).getTime()>23*3600000) throw Error('Checkout creation requires reconciliation.');
    let session: Stripe.Checkout.Session;
    try {
      session = await stripe.checkout.sessions.create({
        mode:'subscription',ui_mode:'embedded_page',redirect_on_completion:'never',allowed_payment_method_types:['card'],customer:customerId,line_items:[{price:attempt.priceId,quantity:1}],
        automatic_tax:{enabled:true},billing_address_collection:'required',customer_update:{address:'auto'},
        client_reference_id:workspaceId,metadata:{workspaceId},subscription_data:{metadata:{workspaceId}},
      },{idempotencyKey:`salesmora-checkout-${attempt.id}`});
    } catch (error) {
      if (error instanceof Stripe.errors.StripeIdempotencyError) throw new BillingCheckoutReconciliationError('Checkout requires reconciliation. Contact support.');
      throw error;
    }
    if (!stripeObjectMatchesEnvironment(session) || session.ui_mode !== 'embedded_page' || !session.client_secret || !session.automatic_tax.enabled || session.billing_address_collection !== 'required') throw Error('Unexpected Checkout mode.');
    await trx('billingCheckoutAttempts').where({id:attempt.id}).update({sessionId:session.id,status:'open',expiresAt:new Date(session.expires_at*1000)});
    await trx('billingAudit').insert({workspaceId,actorId:userId,action:'checkout.created',details:JSON.stringify({plan:attempt.plan,catalogVersion:workspacePlanCatalogVersion})});
    return {clientSecret:session.client_secret};
  });
  if (!result && retryExpired) return createWorkspaceCheckout(db,userId,workspaceId,baseURL,false);
  if (!result) throw Error('Checkout expired. Try again.');
  return result;
}
