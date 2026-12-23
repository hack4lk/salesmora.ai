import { beforeEach, expect, it, vi } from 'vitest';
import { team } from '../../../features/ai-connections/ai-connections.fixtures';
import WorkspaceAIConnections from './page';

const mocks = vi.hoisted(() => ({ session: vi.fn(), find: vi.fn(), read: vi.fn() }));
vi.mock('../../../server/ai-connections/runtime', () => ({ mcpProvider: () => undefined }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw Error(path);
  },
  notFound: () => {
    throw Error('not found');
  },
}));
vi.mock('../../../server/auth/auth', () => ({ auth: {} }));
vi.mock('../../../server/auth/session', () => ({ getSession: mocks.session }));
vi.mock('../../../server/workspaces/store', () => ({ database: () => 'db', findWorkspace: mocks.find }));
vi.mock('../../../server/authorization/permissions', () => ({
  permissionsForWorkspace: async () => ['leads.read'],
  workspaceCapabilities: () => ({}),
  workspaceNavigationPages: async () => ['ai-connections'],
}));
vi.mock('@salesmora/data', () => ({
  AuthorizationAccessError: class extends Error {},
  readAIConnectionsPage: mocks.read,
}));
vi.mock('../../../features/workspace/workspace-shell/workspace-shell', () => ({
  WorkspaceShell: () => null,
}));
vi.mock('../../../features/ai-connections/ai-connections-page/ai-connections-page', () => ({
  AIConnectionsPage: () => null,
}));

const render = (workspace?: string | string[]) =>
  WorkspaceAIConnections({ searchParams: Promise.resolve({ workspace }) });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ user: { id: 'alex', name: 'Alex', email: 'alex@example.test' } });
  mocks.find.mockResolvedValue({ id: team.workspaceId, businessName: 'Fixture' });
  mocks.read.mockResolvedValue({ data: team, context: { membership: { role: 'owner' } } });
});
it('requires a signed-in user before looking up a workspace', async () => {
  mocks.session.mockResolvedValue(null);
  await expect(render()).rejects.toThrow('/login');
  expect(mocks.find).not.toHaveBeenCalled();
});
it('rejects malformed, duplicate and inaccessible workspace selections', async () => {
  await expect(render('bad')).rejects.toThrow('not found');
  await expect(render([team.workspaceId, team.workspaceId])).rejects.toThrow('not found');
  expect(mocks.find).not.toHaveBeenCalled();
  mocks.find.mockResolvedValue(undefined);
  await expect(render(team.workspaceId)).rejects.toThrow('not found');
  await expect(render()).rejects.toThrow('/setup');
  expect(mocks.read).not.toHaveBeenCalled();
});
it('scopes the page to the selected workspace and passes only the connection projection to the panel', async () => {
  const page = await render(team.workspaceId);
  expect(mocks.find).toHaveBeenCalledWith(team.viewerId, team.workspaceId);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith(
    'db',
    { userId: team.viewerId, workspaceId: team.workspaceId },
    ['leads.read'],
  );
  expect(page.props.currentPage).toBe('ai-connections');
  expect(page.props.children.props).toEqual({ state: 'ready', initial: team });
});
