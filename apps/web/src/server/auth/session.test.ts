import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ session: vi.fn(), account: vi.fn(), legal: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('./auth', () => ({ auth: { api: { getSession: mocks.session } } }));
vi.mock('../workspaces/store', () => ({ database: () => () => {
  const query = { where: () => query, whereNull: () => query, first: mocks.account };
  return query;
} }));
vi.mock('@salesmora/data/legal-gate', () => ({ readLegalGateStatus: mocks.legal }));

import { getLegalCompliantAuthenticatedSession, getSession } from './session';

beforeEach(() => {
  mocks.session.mockReset().mockResolvedValue({ user: { id: 'existing-user' } });
  mocks.account.mockReset().mockResolvedValue({ id: 'existing-user' });
  mocks.legal.mockReset().mockResolvedValue({ enabled: true, accepted: false });
});

describe('legal session enforcement', () => {
  it('denies a pending existing session unless an approved exception is requested', async () => {
    expect(await getSession()).toBeNull();
    expect(await getLegalCompliantAuthenticatedSession()).toBeNull();
    expect(await getSession({ allowPendingLegal: true })).toMatchObject({ user: { id: 'existing-user' } });
  });
  it('preserves accepted and disabled gate sessions', async () => {
    mocks.legal.mockResolvedValueOnce({ enabled: true, accepted: true }).mockResolvedValueOnce({ enabled: false });
    expect(await getSession()).toMatchObject({ user: { id: 'existing-user' } });
    expect(await getSession()).toMatchObject({ user: { id: 'existing-user' } });
  });
  it('does not allow unavailable accounts even for exceptions', async () => {
    mocks.account.mockResolvedValueOnce(undefined);
    expect(await getSession({ allowPendingLegal: true })).toBeNull();
    mocks.session.mockResolvedValueOnce(null);
    expect(await getSession({ allowPendingLegal: true })).toBeNull();
  });
});
