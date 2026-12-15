import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from 'knex';
import type Stripe from 'stripe';
import { recordBillingEvent } from './events';

afterEach(() => vi.unstubAllEnvs());

describe.each(['sandbox', 'production'])('%s billing event inbox', environment => {
  it('records only matching event scope and checkout identifiers with duplicate protection', async () => {
    vi.stubEnv('STRIPE_ENVIRONMENT', environment);
    const live = environment === 'production';
    const ignore = vi.fn();
    const onConflict = vi.fn(() => ({ ignore }));
    const insert = vi.fn(() => ({ onConflict }));
    const db = vi.fn(() => ({ insert })) as unknown as Knex;
    const sessionId = live ? 'cs_live_fixture' : 'cs_test_fixture';
    const event = {
      id:'evt_fixture', type:'checkout.session.completed', livemode:live,
      data:{ object:{ id:sessionId } },
    } as Stripe.Event;
    await recordBillingEvent(db, event);
    expect(insert).toHaveBeenCalledWith({
      id:event.id, type:event.type, objectId:sessionId,
    });
    expect(onConflict).toHaveBeenCalledWith('id');
    expect(ignore).toHaveBeenCalledOnce();
    insert.mockClear();
    await expect(recordBillingEvent(db, { ...event, livemode:!live })).rejects.toThrow('scope');
    await expect(recordBillingEvent(db, { ...event, account:'acct_other' })).rejects.toThrow('scope');
    const wrongObject = {
      ...event, data:{ object:{ id:live ? 'cs_test_wrong' : 'cs_live_wrong' } },
    } as Stripe.Event;
    await expect(recordBillingEvent(db, wrongObject)).rejects.toThrow('object');
    expect(insert).not.toHaveBeenCalled();
  });
});
