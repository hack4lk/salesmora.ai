import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthorizationAccessError, WorkspaceSuspendedError } from '@salesmora/data';
import { GET, POST } from './route';

const mocks = vi.hoisted(() => ({ session: vi.fn(), list: vi.fn(), change: vi.fn() }));
vi.mock('../../../server/auth/session', () => ({ getSession: mocks.session }));
vi.mock('../../../server/workspaces/store', () => ({ database: () => 'web' }));
vi.mock('@salesmora/data', () => ({
  AuthorizationAccessError: class extends Error {},
  WorkspaceSuspendedError: class extends Error {},
  listAIConnections: mocks.list,
  changeAIConnection: mocks.change,
}));
vi.mock('server-only', () => ({}));

const origin = 'https://example.test';
const workspaceId = '00000000-0000-4000-8000-000000000001';
const url = origin + '/api/ai-connections';
const get = (query = 'workspace=' + workspaceId, headers?: Record<string, string>) =>
  GET(new Request(url + '?' + query, { headers }));
const post = (input: unknown, headers = {}) =>
  POST(
    new Request(url, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...headers },
      body: typeof input === 'string' ? input : JSON.stringify(input),
    }),
  );
const eligibility = { action: 'eligibility', workspaceId, memberId: 'other', enabled: false };
const disconnect = {
  action: 'disconnect',
  workspaceId,
  connectionId: '00000000-0000-4000-8000-000000000002',
};
const actor = { workspaceId, userId: 'viewer' };

beforeEach(() => {
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ user: { id: actor.userId } });
});
afterEach(() => vi.unstubAllEnvs());

it('requires a web session and refuses agent bearer credentials', async () => {
  const headers = { authorization: 'Bearer fixture' };
  expect((await get(undefined, headers)).status).toBe(401);
  expect((await post(disconnect, headers)).status).toBe(401);
  mocks.session.mockResolvedValue(null);
  expect((await get()).status).toBe(401);
  expect((await post(eligibility)).status).toBe(401);
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.change).not.toHaveBeenCalled();
});

it('returns private workspace data for the signed-in viewer', async () => {
  mocks.list.mockResolvedValue({ used: 1 });
  const response = await get();
  expect(await response.json()).toEqual({ used: 1 });
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(mocks.list).toHaveBeenCalledWith('web', actor);
  expect((await get('workspace=' + workspaceId + '&workspace=' + workspaceId)).status).toBe(400);
  expect((await get('workspace=' + workspaceId + '&userId=other')).status).toBe(400);
});

it.each([eligibility, disconnect])('derives the actor from the session for $action', async (change) => {
  expect(await (await post(change)).json()).toEqual({ ok: true });
  expect(mocks.change).toHaveBeenCalledWith('web', actor, change);
});

it('rejects cross-origin, malformed, oversized and unauthorized command shapes before mutation', async () => {
  expect((await post(disconnect, { origin: 'https://other.test' })).status).toBe(403);
  expect((await post(disconnect, { 'content-type': 'text/plain' })).status).toBe(415);
  expect((await post('x'.repeat(2049))).status).toBe(413);
  for (const input of [
    '{',
    { ...disconnect, userId: 'other' },
    { ...eligibility, enabled: 'true' },
    { action: 'connect', workspaceId, application: 'claude' },
  ]) {
    expect((await post(input)).status).toBe(400);
  }
  expect(mocks.change).not.toHaveBeenCalled();
});

it('keeps failures private and handles workspace suspension', async () => {
  mocks.change.mockRejectedValueOnce(new AuthorizationAccessError());
  expect((await post(disconnect)).status).toBe(404);
  mocks.list.mockRejectedValueOnce(new WorkspaceSuspendedError());
  expect((await get()).status).toBe(423);
  mocks.list.mockRejectedValueOnce(new Error('private detail'));
  const response = await get();
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain('private detail');
});
