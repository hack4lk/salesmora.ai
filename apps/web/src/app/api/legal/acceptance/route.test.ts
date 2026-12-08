import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ session: vi.fn(), record: vi.fn() }));
vi.mock('../../../../server/auth/session', () => ({ getSession: mocks.session }));
vi.mock('../../../../server/workspaces/store', () => ({ database: () => 'db' }));
vi.mock('@salesmora/data/legal-gate', () => ({ recordLegalAcceptance: mocks.record }));

import { POST } from './route';

const termsDocumentId = '00000000-0000-4000-8000-000000000001';
const privacyDocumentId = '00000000-0000-4000-8000-000000000002';
const valid = { termsDocumentId, privacyDocumentId, agreed: true };
const request = (body: unknown, origin = 'https://app.example.test') => new Request('https://app.example.test/api/legal/acceptance', {
  method: 'POST', headers: { origin }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_URL', 'https://app.example.test');
  mocks.session.mockReset().mockResolvedValue({ user: { id: 'user' } });
  mocks.record.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());

describe('legal acceptance endpoint', () => {
  it('requires a same-origin authenticated request and explicit agreement', async () => {
    expect((await POST(request(valid, 'https://elsewhere.test'))).status).toBe(403);
    mocks.session.mockResolvedValueOnce(null);
    expect((await POST(request(valid))).status).toBe(401);
    expect((await POST(request({ ...valid, agreed: false }))).status).toBe(400);
    expect((await POST(request({ ...valid, extra: true }))).status).toBe(400);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it('records the displayed document IDs for the authenticated individual', async () => {
    const response = await POST(request(valid));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.record).toHaveBeenCalledWith('db', 'user', termsDocumentId, privacyDocumentId);
  });
  it('rejects stale document IDs', async () => {
    mocks.record.mockResolvedValue(false);
    expect((await POST(request(valid))).status).toBe(409);
  });
  it('fails without claiming acceptance when evidence storage is unavailable', async () => {
    mocks.record.mockRejectedValue(new Error('database unavailable'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await POST(request(valid));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'Your agreement could not be saved.' });
    } finally {
      log.mockRestore();
    }
  });
});
