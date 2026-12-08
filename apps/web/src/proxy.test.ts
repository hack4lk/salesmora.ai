import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ session: vi.fn(), status: vi.fn() }));
vi.mock('./server/auth/auth', () => ({ auth: { api: { getSession: mocks.session } } }));
vi.mock('./server/workspaces/store', () => ({ database: () => 'db' }));
vi.mock('@salesmora/data/legal-gate', () => ({ readLegalGateStatus: mocks.status }));

import { proxy } from './proxy';

const request = (path: string, method = 'GET') => new NextRequest(`https://app.example.test${path}`, {
  method, headers: { host: 'app.example.test' },
});
beforeEach(() => {
  mocks.session.mockReset().mockResolvedValue({ user: { id: 'existing-user' } });
  mocks.status.mockReset().mockResolvedValue({ enabled: true, accepted: false });
});

describe('legal gate proxy', () => {
  it('redirects pending existing sessions and rejects protected API calls', async () => {
    const page = await proxy(request('/home'));
    expect(page.status).toBe(307);
    expect(page.headers.get('location')).toBe('https://app.example.test/legal-acceptance');
    const api = await proxy(request('/api/leads'));
    expect(api.status).toBe(428);
    expect(await api.json()).toMatchObject({ code: 'legal_acceptance_required' });
    expect((await proxy(request('/home', 'POST'))).status).toBe(303);
    expect(mocks.status).toHaveBeenCalledWith('db', 'existing-user');
  });
  it('preserves public and approved exception routes', async () => {
    for (const [path, method] of [['/terms', 'GET'], ['/api/stripe/webhook', 'POST'], ['/api/account/delete', 'POST']]) {
      expect((await proxy(request(path, method))).headers.get('x-middleware-next')).toBe('1');
    }
    expect(mocks.session).not.toHaveBeenCalled();
  });
  it('allows accepted, disabled and unauthenticated sessions through', async () => {
    mocks.status.mockResolvedValueOnce({ enabled: true, accepted: true }).mockResolvedValueOnce({ enabled: false });
    expect((await proxy(request('/home'))).headers.get('x-middleware-next')).toBe('1');
    expect((await proxy(request('/home'))).headers.get('x-middleware-next')).toBe('1');
    mocks.session.mockResolvedValueOnce(null);
    expect((await proxy(request('/home'))).headers.get('x-middleware-next')).toBe('1');
  });
  it('fails closed when the gate cannot be checked', async () => {
    mocks.status.mockRejectedValueOnce(new Error('database unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try { expect((await proxy(request('/api/leads'))).status).toBe(503); }
    finally { log.mockRestore(); }
  });
});
