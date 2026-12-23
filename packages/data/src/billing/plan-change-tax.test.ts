import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from 'knex';

const mocks = vi.hoisted(() => ({
  sub: vi.fn(),
  preview: vi.fn(),
  updateSubscription: vi.fn(),
  createSchedule: vi.fn(),
  updateSchedule: vi.fn(),
}));
vi.mock('./checkout', () => ({ lockWorkspaceBilling: vi.fn(), ownerBilling: vi.fn() }));
vi.mock('./events', () => ({ reconcileWorkspaceSubscription: vi.fn() }));
vi.mock('../lead-capture/capacity', () => ({ assertCaptureDowngrade: vi.fn() }));
vi.mock('./stripe', async importOriginal => ({
  ...await importOriginal<typeof import('./stripe')>(),
  stripeBilling: () => ({
    subscriptions: { retrieve: mocks.sub, update: mocks.updateSubscription },
    invoices: { createPreview: mocks.preview },
    subscriptionSchedules: { create: mocks.createSchedule, update: mocks.updateSchedule },
  }),
  stripePlanPrice: (plan: string) => `price_${plan}`,
  paidPlanForStripePrice: (price: string) => price.replace('price_', ''),
  verifyPlanPrice: vi.fn(),
}));

import { confirmPlanChange, previewPlanChange } from './plan-changes';

type Quote = {
  id: string; workspaceId: string; actorId: string; targetPlan: string; kind: string;
  basis: Record<string, unknown> | null; amountDue: number; prorationAt: number;
  createdAt: Date; state: string; scheduleId: string | null;
};
let quotes: Quote[];
let subscription: {
  id: string; livemode: boolean; customer: string; metadata: { workspaceId: string };
  status: string; pending_update: null; schedule: null; cancel_at_period_end: boolean;
  latest_invoice: null; automatic_tax: { enabled: boolean };
  items: { data: { id: string; quantity: number; price: { id: string }; current_period_start: number; current_period_end: number }[] };
};

function database() {
  const trx = (table: string) => {
    let statuses: string[] | undefined;
    let id: string | undefined;
    let excludedId: string | undefined;
    const query = {
      where: (value: { id?: string }) => { id = value.id; return query; },
      whereNot: (value: { id?: string }) => { excludedId = value.id; return query; },
      whereIn: (_column: string, values: string[]) => { statuses = values; return query; },
      forUpdate: () => query,
      first: async () => {
        if (table === 'workspaceSubscriptions') return { customerId: 'cus_fixture', subscriptionId: 'sub_fixture' };
        if (table === 'billingPlanChanges') return quotes.find(quote => (!id || quote.id === id) && quote.id !== excludedId && (!statuses || statuses.includes(quote.state)));
      },
      insert: async (value: Omit<Quote, 'basis' | 'createdAt' | 'state' | 'scheduleId'> & { basis: string }) => {
        if (table === 'billingPlanChanges') quotes.push({ ...value, basis: JSON.parse(value.basis), createdAt: new Date(), state: 'quoted', scheduleId: null });
      },
      update: async (value: Partial<Quote>) => {
        if (table === 'billingPlanChanges') {
          const quote = quotes.find(item => item.id === id);
          if (quote) Object.assign(quote, value);
        }
      },
    };
    return query;
  };
  return { transaction: async (run: (transaction: typeof trx) => Promise<unknown>) => run(trx) } as Knex;
}

beforeEach(() => {
  vi.clearAllMocks();
  quotes = [];
  const now = Math.floor(Date.now() / 1000);
  subscription = {
    id: 'sub_fixture', livemode: false, customer: 'cus_fixture', metadata: { workspaceId: 'workspace' },
    status: 'active', pending_update: null, schedule: null, cancel_at_period_end: false,
    latest_invoice: null, automatic_tax: { enabled: true },
    items: { data: [{ id: 'si_fixture', quantity: 1, price: { id: 'price_standard' }, current_period_start: now - 1000, current_period_end: now + 86_400 }] },
  };
  mocks.sub.mockImplementation(async () => subscription);
  mocks.preview.mockResolvedValue({ livemode: false, currency: 'usd', amount_due: 2060, automatic_tax: { enabled: true, status: 'complete' } });
  mocks.createSchedule.mockResolvedValue({ id: 'sched_fixture' });
  mocks.updateSchedule.mockResolvedValue({});
});

afterEach(() => vi.unstubAllEnvs());
describe.each(['sandbox', 'production'])('%s tax-aware plan changes', environment => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_ENVIRONMENT', environment);
    subscription.livemode = environment === 'production';
    mocks.preview.mockResolvedValue({ livemode: subscription.livemode, currency: 'usd', amount_due: 2060, automatic_tax: { enabled: true, status: 'complete' } });
  });
  it('quotes Stripe’s tax-inclusive upgrade amount and rejects a changed total before mutation', async () => {
    const db = database();
    const quote = await previewPlanChange(db, 'owner', 'workspace', 'premium');
    expect(quote.amountDue).toBe(2060);
    mocks.preview.mockResolvedValue({ livemode: subscription.livemode, currency: 'usd', amount_due: 2090, automatic_tax: { enabled: true, status: 'complete' } });
    await expect(confirmPlanChange(db, 'owner', 'workspace', quote.id)).rejects.toThrow('Price changed.');
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
  });

  it.each(['requires_location_inputs', 'failed'])('rejects an incomplete tax preview: %s', async status => {
    mocks.preview.mockResolvedValue({ currency: 'usd', amount_due: 2000, automatic_tax: { enabled: true, status } });
    await expect(previewPlanChange(database(), 'owner', 'workspace', 'premium')).rejects.toThrow('Unsupported invoice.');
    expect(quotes).toHaveLength(0);
  });

  it('rejects paid changes without automatic tax but still permits a cancellation quote', async () => {
    subscription.automatic_tax.enabled = false;
    await expect(previewPlanChange(database(), 'owner', 'workspace', 'premium')).rejects.toThrow('Subscription tax settings require review.');
    await expect(previewPlanChange(database(), 'owner', 'workspace', 'free')).resolves.toMatchObject({ kind: 'free', amountDue: 0 });
  });

  it('preserves automatic tax on both downgrade phases', async () => {
    subscription.items.data[0].price.id = 'price_premium';
    const db = database();
    const quote = await previewPlanChange(db, 'owner', 'workspace', 'standard');
    await expect(confirmPlanChange(db, 'owner', 'workspace', quote.id)).rejects.toThrow('all workspace AI connections');
    expect(mocks.updateSchedule).not.toHaveBeenCalled();
    await expect(confirmPlanChange(db, 'owner', 'workspace', quote.id, false, undefined, { acknowledgeAiDisconnect: true })).resolves.toEqual({ status: 'scheduled' });
    expect(mocks.updateSchedule).toHaveBeenCalledWith('sched_fixture', expect.objectContaining({
      default_settings: { automatic_tax: { enabled: true } },
      phases: [
        expect.objectContaining({ automatic_tax: { enabled: true }, items: [{ price: 'price_premium', quantity: 1 }] }),
        expect.objectContaining({ automatic_tax: { enabled: true }, items: [{ price: 'price_standard', quantity: 1 }] }),
      ],
    }), expect.anything());
  });
  it('refuses another mode before a paid plan mutation', async () => {
    subscription.livemode = environment !== 'production';
    await expect(previewPlanChange(database(), 'owner', 'workspace', 'premium')).rejects.toThrow('Subscription mapping changed.');
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
    expect(mocks.createSchedule).not.toHaveBeenCalled();
  });
});
