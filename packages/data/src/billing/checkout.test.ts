import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from 'knex';
import Stripe from 'stripe';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  retrieve: vi.fn(),
  expire: vi.fn(),
  customer: vi.fn(),
  verifyPrice: vi.fn(),
}));
vi.mock('./stripe', async importOriginal => ({
  ...await importOriginal<typeof import('./stripe')>(),
  stripeBilling: () => ({
    customers: { retrieve: mocks.customer },
    checkout: { sessions: { create: mocks.create, retrieve: mocks.retrieve, expire: mocks.expire } },
  }),
  stripePlanPrice: () => 'price_starter',
  verifyPlanPrice: mocks.verifyPrice,
}));
vi.mock('../authorization/store', () => ({ loadWorkspaceAuthorization: vi.fn() }));
vi.mock('@salesmora/domain', async importOriginal => ({
  ...await importOriginal<typeof import('@salesmora/domain')>(),
  authorize: () => ({ allowed: true }),
}));

import { BillingCheckoutReconciliationError, createWorkspaceCheckout } from './checkout';

type Attempt = { id: string; workspaceId: string; plan: string; priceId: string; status: string; sessionId?: string; createdAt: Date };
let attempts: Attempt[];
let billing: { intendedPlan: string; subscriptionId: null; customerId: string };

function database() {
  const trx = Object.assign((table: string) => {
    let statuses: string[] | undefined;
    let id: string | undefined;
    const query = {
      join: () => query,
      select: () => query,
      forShare: () => query,
      forUpdate: () => query,
      orderBy: () => query,
      where: (value: { id?: string }) => { id = value.id; return query; },
      whereIn: (_column: string, values: string[]) => { statuses = values; return query; },
      first: async () => {
        if (table === 'workspaces as w') return { email: 'owner@example.test' };
        if (table === 'workspaceSubscriptions') return billing;
        if (table === 'billingCheckoutAttempts') return attempts.find(attempt => (!id || attempt.id === id) && (!statuses || statuses.includes(attempt.status)));
      },
      insert: async (value: Omit<Attempt, 'status' | 'createdAt'>) => {
        if (table === 'billingCheckoutAttempts') attempts.push({ ...value, status: 'creating', createdAt: new Date() });
      },
      update: async (value: Partial<Attempt>) => {
        if (table === 'billingCheckoutAttempts') {
          const attempt = attempts.find(item => item.id === id);
          if (attempt) Object.assign(attempt, value);
        }
      },
    };
    return query;
  }, { raw: vi.fn(), isTransaction: true, fn: { now: () => new Date() } });
  return { transaction: async (run: (transaction: typeof trx) => Promise<unknown>) => run(trx) } as Knex;
}

const session = {
  id: 'cs_test_fixture', livemode: false, status: 'open', ui_mode: 'embedded_page',
  client_secret: 'secret_fixture', expires_at: 2_000_000_000,
  automatic_tax: { enabled: true }, billing_address_collection: 'required',
};

beforeEach(() => {
  attempts = [];
  billing = { intendedPlan: 'starter', subscriptionId: null, customerId: 'cus_test_fixture' };
  vi.clearAllMocks();
  mocks.verifyPrice.mockResolvedValue({ id: 'price_starter', tax_behavior: 'exclusive' });
  mocks.customer.mockResolvedValue({ deleted: false, livemode: false, shipping: null });
  mocks.create.mockResolvedValue(session);
  mocks.retrieve.mockResolvedValue(session);
});

afterEach(() => vi.unstubAllEnvs());
describe.each(['sandbox', 'production'])('%s subscription checkout tax', environment => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_ENVIRONMENT', environment);
    const livemode = environment === 'production';
    mocks.customer.mockResolvedValue({ deleted: false, livemode, shipping: null });
    mocks.create.mockResolvedValue({ ...session, livemode });
    mocks.retrieve.mockResolvedValue({ ...session, livemode });
  });
  it('creates tax-enabled checkout with an updated billing address and reuses it on retry', async () => {
    const db = database();
    await expect(createWorkspaceCheckout(db, 'owner', 'workspace', 'https://example.test')).resolves.toEqual({ clientSecret: 'secret_fixture' });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
      customer: 'cus_test_fixture',
      automatic_tax: { enabled: true },
      billing_address_collection: 'required',
      customer_update: { address: 'auto' },
    }), { idempotencyKey: `salesmora-checkout-${attempts[0].id}` });
    await expect(createWorkspaceCheckout(db, 'owner', 'workspace', 'https://example.test')).resolves.toEqual({ clientSecret: 'secret_fixture' });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('expires a pre-tax open session before creating a replacement', async () => {
    attempts.push({ id: 'old', workspaceId: 'workspace', plan: 'starter', priceId: 'price_starter', status: 'open', sessionId: 'cs_old', createdAt: new Date() });
    mocks.retrieve.mockResolvedValue({ ...session, livemode: environment === 'production', id: 'cs_old', automatic_tax: { enabled: false } });
    await createWorkspaceCheckout(database(), 'owner', 'workspace', 'https://example.test');
    expect(mocks.expire).toHaveBeenCalledWith('cs_old');
    expect(attempts[0].status).toBe('expired');
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('does not replace a completed legacy checkout', async () => {
    attempts.push({ id: 'old', workspaceId: 'workspace', plan: 'starter', priceId: 'price_starter', status: 'complete', sessionId: 'cs_old', createdAt: new Date() });
    mocks.retrieve.mockResolvedValue({ ...session, livemode: environment === 'production', status: 'complete', automatic_tax: { enabled: false } });
    await expect(createWorkspaceCheckout(database(), 'owner', 'workspace', 'https://example.test')).rejects.toThrow('Payment is being confirmed.');
    expect(mocks.expire).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('rejects an existing shipping address rather than using it as the tax location', async () => {
    mocks.customer.mockResolvedValue({ deleted: false, shipping: { address: { country: 'US' } } });
    await expect(createWorkspaceCheckout(database(), 'owner', 'workspace', 'https://example.test')).rejects.toBeInstanceOf(BillingCheckoutReconciliationError);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('requires reconciliation if the configured price differs from the durable attempt', async () => {
    attempts.push({ id: 'old', workspaceId: 'workspace', plan: 'starter', priceId: 'price_old', status: 'creating', createdAt: new Date() });
    await expect(createWorkspaceCheckout(database(), 'owner', 'workspace', 'https://example.test')).rejects.toBeInstanceOf(BillingCheckoutReconciliationError);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('requires reconciliation instead of replacing an ambiguous idempotent attempt', async () => {
    mocks.create.mockRejectedValue(new Stripe.errors.StripeIdempotencyError());
    await expect(createWorkspaceCheckout(database(), 'owner', 'workspace', 'https://example.test')).rejects.toBeInstanceOf(BillingCheckoutReconciliationError);
    expect(attempts).toHaveLength(1);
    expect(attempts[0].status).toBe('creating');
  });
  it('rejects mismatched provider mode before creating or reusing checkout', async () => {
    mocks.customer.mockResolvedValue({ deleted: false, livemode: environment !== 'production', shipping: null });
    await expect(createWorkspaceCheckout(database(), 'owner', 'workspace', 'https://example.test')).rejects.toBeInstanceOf(BillingCheckoutReconciliationError);
    expect(mocks.create).not.toHaveBeenCalled();
    mocks.customer.mockResolvedValue({ deleted: false, livemode: environment === 'production', shipping: null });
    attempts = [];
    attempts.push({ id: 'old', workspaceId: 'workspace', plan: 'starter', priceId: 'price_starter', status: 'open', sessionId: 'cs_old', createdAt: new Date() });
    mocks.retrieve.mockResolvedValue({ ...session, livemode: environment !== 'production' });
    await expect(createWorkspaceCheckout(database(), 'owner', 'workspace', 'https://example.test')).rejects.toThrow('Unexpected Checkout mode.');
    expect(mocks.expire).not.toHaveBeenCalled();
  });
});
