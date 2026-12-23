import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Knex } from 'knex';

const mocks = vi.hoisted(() => ({ quote: { kind: 'upgrade', targetPlan: 'premium', state: 'scheduled' }, owner: vi.fn(), lock: vi.fn() }));
vi.mock('./checkout', () => ({ lockWorkspaceBilling: mocks.lock, ownerBilling: mocks.owner, createWorkspaceCheckout: vi.fn() }));
vi.mock('./stripe', () => ({ stripeBilling: () => ({}), stripePlanPrice: vi.fn(), verifyPlanPrice: vi.fn() }));
vi.mock('./events', () => ({ reconcileWorkspaceSubscription: vi.fn() }));

import { confirmPlanChange } from './plan-changes';

const transaction = (table: string) => {
  const query = {
    where: () => query, whereIn: () => query, forUpdate: () => query,
    first: async () => table === 'billingPlanChanges' ? mocks.quote : undefined,
  };
  return query;
};
const db = { transaction: async (run: (trx: typeof transaction) => Promise<unknown>) => run(transaction) } as Knex;

beforeEach(() => {
  mocks.quote = { kind: 'upgrade', targetPlan: 'premium', state: 'scheduled' };
  mocks.owner.mockReset();
  mocks.lock.mockReset();
});

describe('cancellation-only confirmation', () => {
  it('rejects a paid-plan quote before any provider action', async () => {
    await expect(confirmPlanChange(db, 'user', 'workspace', 'quote', false, undefined, { cancellationOnly: true }))
      .rejects.toThrow('Only subscription cancellation is available.');
    expect(mocks.lock).toHaveBeenCalled();
    expect(mocks.owner).toHaveBeenCalled();
  });
  it('permits an existing cancellation quote', async () => {
    mocks.quote = { kind: 'free', targetPlan: 'free', state: 'scheduled' };
    await expect(confirmPlanChange(db, 'user', 'workspace', 'quote', false, undefined, { cancellationOnly: true }))
      .resolves.toEqual({ status: 'scheduled' });
  });
});
