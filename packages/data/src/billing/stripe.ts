import Stripe from 'stripe';
import { paidWorkspacePlanIds, type PaidWorkspacePlanId } from '@salesmora/contracts';
import { getWorkspacePlan } from '@salesmora/domain';

export function sandboxBillingEnabled(env: NodeJS.ProcessEnv = process.env) {
  return !stripeLiveMode(env) && env.BILLING_SANDBOX_ENABLED === 'true';
}
export function stripeLiveMode(env: NodeJS.ProcessEnv = process.env) {
  const environment = env.STRIPE_ENVIRONMENT ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') throw Error('Invalid Stripe environment.');
  return environment === 'production';
}
export function workspaceBillingEnabled(env: NodeJS.ProcessEnv = process.env) {
  if (stripeLiveMode(env)) {
    if (env.BILLING_SANDBOX_ENABLED === 'true') throw Error('Sandbox billing cannot enable production Stripe.');
    return env.BILLING_ENABLED === 'true';
  }
  return env.BILLING_ENABLED === 'true' || sandboxBillingEnabled(env);
}
export function stripeObjectMatchesEnvironment(object: { livemode: boolean }, env: NodeJS.ProcessEnv = process.env) {
  return object.livemode === stripeLiveMode(env);
}
export function stripePublishableKey(env: NodeJS.ProcessEnv = process.env) {
  const key = env.STRIPE_PUBLISHABLE_KEY;
  return key?.startsWith(stripeLiveMode(env) ? 'pk_live_' : 'pk_test_') ? key : undefined;
}
export function stripeBilling(env: NodeJS.ProcessEnv = process.env) {
  const live = stripeLiveMode(env);
  if (!workspaceBillingEnabled(env) || !(live ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/).test(env.STRIPE_SECRET_KEY ?? '')) {
    throw Error('Stripe billing is unavailable or its credentials do not match the configured environment.');
  }
  if (live) {
    let origin: URL;
    try { origin = new URL(env.BETTER_AUTH_URL ?? ''); }
    catch { throw Error('Production billing requires a configured HTTPS origin.'); }
    if (env.NODE_ENV !== 'production' || env.RAILWAY_ENVIRONMENT_NAME !== 'production' ||
        origin.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname) ||
        origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
      throw Error('Live Stripe is restricted to the production deployment with an HTTPS origin.');
    }
  }
  return new Stripe(env.STRIPE_SECRET_KEY!, { timeout: 10_000, maxNetworkRetries: 1 });
}
export function stripeSandbox(env: NodeJS.ProcessEnv = process.env) {
  if (!sandboxBillingEnabled(env) || !/^(sk|rk)_test_/.test(env.STRIPE_SECRET_KEY ?? '')) throw Error('Sandbox billing is unavailable.');
  return stripeBilling(env);
}
export function stripePlanPrice(plan: PaidWorkspacePlanId, env: NodeJS.ProcessEnv = process.env) {
  const id = env[`STRIPE_${plan.toUpperCase()}_MONTHLY_PRICE_ID`];
  if (!id || !/^price_[a-zA-Z0-9]+$/.test(id)) throw Error('Stripe price is not configured.');
  return id;
}
export function paidPlanForStripePrice(priceId: string, env: NodeJS.ProcessEnv = process.env) {
  const matches = paidWorkspacePlanIds.filter(plan => env[`STRIPE_${plan.toUpperCase()}_MONTHLY_PRICE_ID`] === priceId);
  return matches.length === 1 ? matches[0] : undefined;
}
export async function verifyPlanPrice(stripe: Stripe, plan: PaidWorkspacePlanId, env: NodeJS.ProcessEnv = process.env) {
  const price = await stripe.prices.retrieve(stripePlanPrice(plan, env));
  const definition = getWorkspacePlan(plan);
  if (!stripeObjectMatchesEnvironment(price, env) || !price.active || price.currency !== 'usd' || price.unit_amount !== definition.monthlyPriceCents || price.recurring?.interval !== 'month' || price.recurring.interval_count !== 1 || price.recurring.usage_type !== 'licensed') throw Error('Stripe price does not match the plan or environment.');
  if (price.tax_behavior !== 'exclusive') throw Error('Stripe price must be tax-exclusive.');
  return price;
}
export function verifyBillingWebhook(body: string, signature: string, env: NodeJS.ProcessEnv = process.env) {
  const secret = env.STRIPE_WEBHOOK_SECRET;
  if (!secret?.startsWith('whsec_')) throw Error('Webhook signing secret is not configured.');
  const event = stripeBilling(env).webhooks.constructEvent(body, signature, secret);
  if (!stripeObjectMatchesEnvironment(event, env) || event.account) throw Error('Unexpected Stripe event scope.');
  return event;
}
export type { Stripe };
