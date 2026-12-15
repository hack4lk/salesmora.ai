import { describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { paidPlanForStripePrice, sandboxBillingEnabled, stripeBilling, stripeObjectMatchesEnvironment, stripePlanPrice, stripePublishableKey, stripeSandbox, verifyBillingWebhook, verifyPlanPrice, workspaceBillingEnabled } from './stripe';
import { billingCheckoutRequestSchema, registrationSchema } from '@salesmora/contracts';
const env={BILLING_SANDBOX_ENABLED:'true',STRIPE_SECRET_KEY:'sk_test_fixture_not_real',STRIPE_WEBHOOK_SECRET:'whsec_fixture_not_real'};
const stripe=new Stripe(env.STRIPE_SECRET_KEY);
const body=JSON.stringify({id:'evt_fixture',object:'event',created:1,livemode:false,type:'checkout.session.completed',data:{object:{id:'cs_test_fixture'}}});
const sign=(payload:string,timestamp?:number)=>stripe.webhooks.generateTestHeaderString({payload,secret:env.STRIPE_WEBHOOK_SECRET,timestamp});
const production = {
  ...env, BILLING_SANDBOX_ENABLED:'false', BILLING_ENABLED:'true', STRIPE_ENVIRONMENT:'production',
  STRIPE_SECRET_KEY:'sk_live_fixture_not_real', STRIPE_PUBLISHABLE_KEY:'pk_live_fixture_not_real',
  NODE_ENV:'production', RAILWAY_ENVIRONMENT_NAME:'production', BETTER_AUTH_URL:'https://salesmora.example.test',
};
describe('production payment boundaries', () => {
  it('requires explicit production opt-in with matching keys and preserves the sandbox-only factory', () => {
    expect(workspaceBillingEnabled(production)).toBe(true);
    expect(sandboxBillingEnabled(production)).toBe(false);
    expect(() => stripeBilling(production)).not.toThrow();
    expect(() => stripeSandbox(production)).toThrow();
    expect(() => stripeBilling({ ...production, BILLING_ENABLED:'false' })).toThrow();
    expect(() => stripeBilling({ ...production, BILLING_SANDBOX_ENABLED:'true' })).toThrow();
    expect(() => stripeBilling({ ...production, STRIPE_ENVIRONMENT:'invalid' })).toThrow();
    expect(() => stripeBilling({ ...production, STRIPE_SECRET_KEY:env.STRIPE_SECRET_KEY })).toThrow();
    expect(() => stripeBilling({ ...env, STRIPE_SECRET_KEY:production.STRIPE_SECRET_KEY })).toThrow();
    expect(stripePublishableKey(production)).toBe(production.STRIPE_PUBLISHABLE_KEY);
    expect(stripePublishableKey({ ...production, STRIPE_PUBLISHABLE_KEY:'pk_test_fixture' })).toBeUndefined();
    expect(stripePublishableKey({ ...env, STRIPE_PUBLISHABLE_KEY:'pk_live_fixture' })).toBeUndefined();
  });
  it.each([
    { NODE_ENV:'development' }, { RAILWAY_ENVIRONMENT_NAME:'staging' }, { BETTER_AUTH_URL:'' },
    { BETTER_AUTH_URL:'http://salesmora.example.test' }, { BETTER_AUTH_URL:'https://localhost' },
    { BETTER_AUTH_URL:'https://user:pass@salesmora.example.test' }, { BETTER_AUTH_URL:'https://salesmora.example.test/path' },
  ])('refuses live Stripe outside an explicit production HTTPS deployment: %j', overrides => {
    expect(() => stripeBilling({ ...production, ...overrides })).toThrow();
  });
  it('verifies live webhook signatures while rejecting signed test and connected-account events', () => {
    const payload = JSON.stringify({ ...JSON.parse(body), livemode:true });
    expect(verifyBillingWebhook(payload, sign(payload), production).livemode).toBe(true);
    for (const value of [JSON.parse(body), { ...JSON.parse(payload), account:'acct_other' }]) {
      const event = JSON.stringify(value);
      expect(() => verifyBillingWebhook(event, sign(event), production)).toThrow('Unexpected Stripe event scope');
    }
    expect(() => verifyBillingWebhook(payload, 't=1,v1=forged', production)).toThrow();
  });
  it.each(['sandbox', 'production'])('rejects prices from the other environment in %s', async environment => {
    const live = environment === 'production';
    const price = {
      id:'price_starter',livemode:live,active:true,currency:'usd',unit_amount:499,
      recurring:{interval:'month',interval_count:1,usage_type:'licensed'},tax_behavior:'exclusive',
    } as Stripe.Price;
    const retrieve = vi.spyOn(stripe.prices, 'retrieve').mockResolvedValue({
      ...price, lastResponse:{ headers:{}, requestId:'req_fixture', statusCode:200 },
    });
    const settings = { STRIPE_ENVIRONMENT:environment, STRIPE_STARTER_MONTHLY_PRICE_ID:price.id };
    try {
      await expect(verifyPlanPrice(stripe, 'starter', settings)).resolves.toMatchObject({ livemode:live });
      retrieve.mockResolvedValue({ ...price, livemode:!live, lastResponse:{ headers:{}, requestId:'req_fixture', statusCode:200 } });
      await expect(verifyPlanPrice(stripe, 'starter', settings)).rejects.toThrow('environment');
      expect(stripeObjectMatchesEnvironment({ livemode:!live }, settings)).toBe(false);
    } finally { retrieve.mockRestore(); }
  });
});
describe('sandbox payment boundaries',()=>{
  it('requires explicit opt-in and refuses live credentials',()=>{
    expect(()=>stripeSandbox({...env,BILLING_SANDBOX_ENABLED:'false'})).toThrow();
    expect(()=>stripeSandbox({...env,STRIPE_SECRET_KEY:'sk_live_fixture_not_real'})).toThrow();
  });
  it('maps Starter to its own sandbox price and preserves previous plans during rollout', () => {
    const prices = { STRIPE_STARTER_MONTHLY_PRICE_ID: 'price_starter', STRIPE_STANDARD_MONTHLY_PRICE_ID: 'price_standard' };
    expect(stripePlanPrice('starter', prices)).toBe('price_starter');
    expect(paidPlanForStripePrice('price_starter', prices)).toBe('starter');
    expect(paidPlanForStripePrice('price_standard', { STRIPE_STANDARD_MONTHLY_PRICE_ID: 'price_standard' })).toBe('standard');
    expect(paidPlanForStripePrice('price_standard', { ...prices, STRIPE_STARTER_MONTHLY_PRICE_ID: 'price_standard' })).toBeUndefined();
  });
  it('accepts only explicitly tax-exclusive plan prices', async () => {
    vi.stubEnv('STRIPE_STARTER_MONTHLY_PRICE_ID', 'price_starter');
    const price = {
      ...({
      id:'price_starter',livemode:false,active:true,currency:'usd',unit_amount:499,
      recurring:{interval:'month',interval_count:1,usage_type:'licensed'},tax_behavior:'exclusive',
      } as Stripe.Price),
      lastResponse: { headers: {}, requestId: 'req_fixture', statusCode: 200 },
    };
    const retrieve = vi.spyOn(stripe.prices, 'retrieve').mockResolvedValue(price);
    try {
      await expect(verifyPlanPrice(stripe, 'starter')).resolves.toBe(price);
      for (const behavior of ['inclusive', 'unspecified'] as const) {
        retrieve.mockResolvedValue({ ...price, tax_behavior: behavior });
        await expect(verifyPlanPrice(stripe, 'starter')).rejects.toThrow('tax-exclusive');
      }
    } finally {
      retrieve.mockRestore();
      vi.unstubAllEnvs();
    }
  });
  it('verifies original bytes and rejects forged, changed or stale signatures',()=>{
    expect(verifyBillingWebhook(body,sign(body),env).id).toBe('evt_fixture');
    expect(()=>verifyBillingWebhook(body,'t=1,v1=forged',env)).toThrow();
    expect(()=>verifyBillingWebhook(body+' ',sign(body),env)).toThrow();
    expect(()=>verifyBillingWebhook(body,sign(body,1),env)).toThrow();
    expect(()=>verifyBillingWebhook(body,sign(body),{...env,STRIPE_WEBHOOK_SECRET:'whsec_wrong'})).toThrow();
  });
  it('rejects correctly signed live-mode and connected-account events',()=>{
    for(const extras of [{livemode:true},{account:'acct_other'}]){
      const payload=JSON.stringify({...JSON.parse(body),...extras});
      expect(()=>verifyBillingWebhook(payload,sign(payload),env)).toThrow('Unexpected Stripe event scope');
    }
  });
  it('accepts only a known plan intent, never caller-selected price or paid claims',()=>{
    const registration={name:'Example Owner',email:'owner@example.com',password:'Fictional-pass-42!',termsAccepted:true};
    expect(registrationSchema.parse({...registration,plan:'premium',registrationPlan:'free',paid:true})).toMatchObject({plan:'premium'});
    expect(registrationSchema.parse({...registration,paid:true})).not.toHaveProperty('paid');
    expect(registrationSchema.safeParse({...registration,plan:'enterprise'}).success).toBe(false);
    expect(billingCheckoutRequestSchema.safeParse({workspaceId:'00000000-0000-4000-8000-000000000000',action:'checkout',priceId:'price_forged'}).success).toBe(false);
  });
});
