import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from 'knex';
const mocks = vi.hoisted(() => ({
  customer:vi.fn(), subscription:vi.fn(), setup:vi.fn(), createSetup:vi.fn(), method:vi.fn(),
  updateCustomer:vi.fn(), updateSubscription:vi.fn(),
}));
vi.mock('./checkout', () => ({ lockWorkspaceBilling:vi.fn(), ownerBilling:vi.fn() }));
vi.mock('./stripe', async importOriginal => ({
  ...await importOriginal<typeof import('./stripe')>(),
  stripeBilling:() => ({
    customers:{ retrieve:mocks.customer, update:mocks.updateCustomer },
    subscriptions:{ retrieve:mocks.subscription, update:mocks.updateSubscription },
    setupIntents:{ create:mocks.createSetup, retrieve:mocks.setup },
    paymentMethods:{ retrieve:mocks.method },
  }),
}));
import { prepareWorkspaceCard, saveWorkspaceCard } from './payment-methods';

type Attempt = Record<string, unknown> & { id:string; state:string; createdAt:Date };
let attempt:Attempt | undefined;
function database() {
  const trx = Object.assign((table:string) => {
    const query = {
      where:() => query, whereIn:() => query, orderBy:() => query, forUpdate:() => query,
      first:async () => table === 'workspaceSubscriptions' ? { customerId:'cus_fixture', subscriptionId:'sub_fixture' } :
        table === 'billingPaymentMethods' ? attempt : undefined,
      insert:async (value:Record<string, unknown> & { id:string }) => {
        if (table === 'billingPaymentMethods') attempt = { ...value, state:'creating', createdAt:new Date() };
      },
      update:async (value:Record<string, unknown>) => {
        if (table === 'billingPaymentMethods' && attempt) Object.assign(attempt, value);
      },
    };
    return query;
  }, { fn:{ now:() => new Date() } });
  return { transaction:async (run:(transaction:typeof trx) => Promise<unknown>) => run(trx) } as unknown as Knex;
}
afterEach(() => vi.unstubAllEnvs());
describe.each(['sandbox', 'production'])('%s saved card boundary', environment => {
  beforeEach(() => {
    vi.clearAllMocks(); attempt = undefined;
    vi.stubEnv('STRIPE_ENVIRONMENT', environment);
    const livemode = environment === 'production';
    const customer = { id:'cus_fixture', livemode, metadata:{ workspaceId:'workspace' }, invoice_settings:{ default_payment_method:null as string | null } };
    const subscription = { id:'sub_fixture', livemode, customer:customer.id, metadata:{ workspaceId:'workspace' }, status:'active', default_payment_method:null as string | null };
    mocks.customer.mockImplementation(async () => customer);
    mocks.subscription.mockImplementation(async () => subscription);
    mocks.createSetup.mockImplementation(async () => ({ id:'seti_fixture', livemode }));
    mocks.setup.mockImplementation(async () => ({
      id:'seti_fixture', livemode, customer:customer.id, metadata:{ workspaceId:'workspace', attemptId:attempt?.id },
      usage:'off_session', status:'succeeded', payment_method:'pm_fixture', client_secret:'seti_fixture_secret',
    }));
    mocks.method.mockResolvedValue({ id:'pm_fixture', livemode, customer:customer.id, type:'card', card:{ brand:'visa', last4:'4242', exp_month:8, exp_year:2028 } });
    mocks.updateCustomer.mockImplementation(async () => { customer.invoice_settings.default_payment_method = 'pm_fixture'; });
    mocks.updateSubscription.mockImplementation(async () => { subscription.default_payment_method = 'pm_fixture'; });
  });
  it('prepares and saves a verified matching-mode card without submitting payment', async () => {
    const db = database();
    const prepared = await prepareWorkspaceCard(db, 'owner', 'workspace');
    expect(prepared).toMatchObject({ confirmed:true, card:{ last4:'4242' } });
    await expect(saveWorkspaceCard(db, 'owner', 'workspace', prepared!.attemptId)).resolves.toEqual({ saved:true });
    expect(attempt?.state).toBe('complete');
    expect(mocks.updateCustomer).toHaveBeenCalledOnce();
    expect(mocks.updateSubscription).toHaveBeenCalledOnce();
  });
  it('refuses another mode before updating either payment default', async () => {
    const db = database();
    const prepared = await prepareWorkspaceCard(db, 'owner', 'workspace');
    mocks.method.mockResolvedValue({ livemode:environment !== 'production', customer:'cus_fixture', type:'card', card:{} });
    await expect(saveWorkspaceCard(db, 'owner', 'workspace', prepared!.attemptId)).rejects.toThrow('Card scope mismatch');
    expect(mocks.updateCustomer).not.toHaveBeenCalled();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
  });
});
