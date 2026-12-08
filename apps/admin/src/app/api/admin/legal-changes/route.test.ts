import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  enabled: vi.fn(), session: vi.fn(), read: vi.fn(), startSchedule: vi.fn(),
  verifyFactor: vi.fn(), commitSchedule: vi.fn(), reviewCorrection: vi.fn(),
}));
vi.mock('../../../../server/admin-legal-runtime', () => ({
  legalChangesEnabled: mocks.enabled,
  adminLegal: {
    read: mocks.read, startSchedule: mocks.startSchedule, verifyFactor: mocks.verifyFactor,
    commitSchedule: mocks.commitSchedule, reviewCorrection: mocks.reviewCorrection,
  },
}));
vi.mock('../../../../server/get-admin-session', () => ({ getAdminSession: mocks.session }));
vi.mock('../../../../server/auth-config', () => ({ getAdminAuthConfiguration: () => ({ trustedOrigin: 'https://admin.example.test' }) }));
vi.mock('../../../../server/admin-legal-publication', () => ({
  AdminLegalPublicationError: class extends Error {
    constructor(message: string, readonly status = 400) { super(message); }
  },
}));

import { GET, POST } from './route';

const origin = 'https://admin.example.test';
const token = 's'.repeat(43);
function request(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${origin}/api/admin/legal-changes`, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-admin-access-email': 'staff@example.test', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.enabled.mockReturnValue(true);
  mocks.session.mockResolvedValue({ user: { id: 'staff', email: 'staff@example.test' }, session: { id: 'session' } });
  mocks.startSchedule.mockResolvedValue({ token });
  mocks.verifyFactor.mockResolvedValue({ verified: true });
  mocks.commitSchedule.mockResolvedValue({ changeId: '00000000-0000-4000-8000-000000000001' });
});

describe('admin legal change route', () => {
  it('is unavailable when disabled and rejects unverified identities', async () => {
    mocks.enabled.mockReturnValueOnce(false);
    expect((await POST(request({}))).status).toBe(404);
    mocks.session.mockResolvedValueOnce(null);
    expect((await POST(request({}))).status).toBe(401);
    expect((await POST(request({}, { 'x-admin-access-email': 'other@example.test' }))).status).toBe(401);
    expect(mocks.startSchedule).not.toHaveBeenCalled();
  });

  it('rejects cross-origin, malformed, oversized and unknown operations', async () => {
    expect((await POST(request({}, { origin: 'https://evil.example.test' }))).status).toBe(403);
    expect((await POST(request('{}', { 'content-type': 'text/plain' }))).status).toBe(415);
    expect((await POST(request('{'))).status).toBe(400);
    expect((await POST(request('x'.repeat(16_385)))).status).toBe(413);
    expect((await POST(request({ operation: 'unexpected' }))).status).toBe(400);
    expect(mocks.startSchedule).not.toHaveBeenCalled();
  });

  it('routes action-bound scheduling and verification to the authorized service', async () => {
    const input = {
      termsDocumentId: '00000000-0000-4000-8000-000000000001',
      privacyDocumentId: '00000000-0000-4000-8000-000000000002',
      expectedCurrent: { termsDocumentId: '00000000-0000-4000-8000-000000000003',
        privacyDocumentId: '00000000-0000-4000-8000-000000000002' },
      effectiveAt: '2099-01-15T12:00:00.000Z', mode: 'normal', reason: 'Reviewed change',
    };
    expect((await POST(request({ operation: 'start-schedule', input }))).status).toBe(200);
    expect(mocks.startSchedule).toHaveBeenCalledWith(
      { userId: 'staff', sessionId: 'session', accessEmail: 'staff@example.test' }, input, expect.any(Object),
    );
    expect((await POST(request({ operation: 'factor', token, method: 'totp', code: '123456' }))).status).toBe(200);
    expect(mocks.verifyFactor).toHaveBeenCalledWith(expect.anything(), token, { method: 'totp', code: '123456' }, expect.anything());
    expect((await POST(request({ operation: 'commit-schedule', token }))).status).toBe(200);
    expect(mocks.commitSchedule).toHaveBeenCalledWith(expect.anything(), token, expect.anything());
  });

  it('rejects read query parameters and suppresses unexpected error details', async () => {
    const get = new NextRequest(`${origin}/api/admin/legal-changes?unexpected=1`,
      { headers: { 'x-admin-access-email': 'staff@example.test' } });
    expect((await GET(get)).status).toBe(400);
    mocks.commitSchedule.mockRejectedValueOnce(Error('sensitive database detail'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = await POST(request({ operation: 'commit-schedule', token }));
    expect(result.status).toBe(503);
    expect(JSON.stringify(await result.json())).not.toContain('sensitive database detail');
    log.mockRestore();
  });
});
