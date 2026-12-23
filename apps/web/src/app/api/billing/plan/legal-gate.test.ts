import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ session: vi.fn(), legal: vi.fn(), preview: vi.fn(), confirm: vi.fn(), undo: vi.fn() }));
vi.mock('../../../../server/auth/session', () => ({ getSession: mocks.session }));
vi.mock('../../../../server/workspaces/store', () => ({ database: () => {
  const query = { insert: () => query, onConflict: () => query, merge: () => query, returning: () => [{ count: 1 }] };
  return Object.assign(() => query, { raw: () => null });
} }));
vi.mock('@salesmora/data/legal-gate', () => ({ readLegalGateStatus: mocks.legal }));
vi.mock('@salesmora/data', () => ({
  CaptureCapacityError: class extends Error {},
  BillingAccessError: class extends Error {},
  workspaceBillingEnabled: () => true,
  previewPlanChange: mocks.preview, confirmPlanChange: mocks.confirm, undoPlanChange: mocks.undo,
}));

import { POST } from './route';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const quoteId = '00000000-0000-4000-8000-000000000002';
const request = (body: object) => new Request('https://app.example.test/api/billing/plan', {
  method: 'POST', headers: { origin: 'https://app.example.test' }, body: JSON.stringify(body),
});
beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_URL', 'https://app.example.test');
  mocks.session.mockReset().mockResolvedValue({ user: { id: 'user' } });
  mocks.legal.mockReset().mockResolvedValue({ enabled: true, accepted: false });
  mocks.preview.mockReset().mockResolvedValue({ id: quoteId });
  mocks.confirm.mockReset().mockResolvedValue({ status: 'scheduled' });
  mocks.undo.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('pending legal billing restrictions', () => {
  it('blocks paid-plan previews and undo while allowing a cancellation preview', async () => {
    expect((await POST(request({ workspaceId, action: 'preview', plan: 'premium' }))).status).toBe(428);
    expect((await POST(request({ workspaceId, action: 'undo', quoteId }))).status).toBe(428);
    expect(mocks.undo).not.toHaveBeenCalled();
    expect((await POST(request({ workspaceId, action: 'preview', plan: 'free' }))).status).toBe(200);
    expect(mocks.preview).toHaveBeenCalledWith(expect.anything(), 'user', workspaceId, 'free');
  });
  it('passes cancellation-only enforcement to confirmation and refresh', async () => {
    expect((await POST(request({ workspaceId, action: 'confirm', quoteId }))).status).toBe(200);
    expect(mocks.confirm).toHaveBeenCalledWith(expect.anything(), 'user', workspaceId, quoteId, false, undefined, { cancellationOnly: true });
    expect((await POST(request({ workspaceId, action: 'refresh', quoteId }))).status).toBe(200);
    expect(mocks.confirm).toHaveBeenLastCalledWith(expect.anything(), 'user', workspaceId, quoteId, true, undefined, { cancellationOnly: true });
  });
});

it('accepts only explicit acknowledgment and passes it to billing', async () => {
  mocks.legal.mockResolvedValue({ enabled: true, accepted: true });
  const body = { workspaceId, action: 'confirm', quoteId };
  expect((await POST(request({ ...body, acknowledgeAiDisconnect: 'true' }))).status).toBe(400);
  expect(mocks.confirm).not.toHaveBeenCalled();
  expect((await POST(request({ ...body, acknowledgeAiDisconnect: true }))).status).toBe(200);
  expect(mocks.confirm).toHaveBeenCalledWith(expect.anything(), 'user', workspaceId, quoteId, false, undefined,
    { cancellationOnly: false, acknowledgeAiDisconnect: true });
});
