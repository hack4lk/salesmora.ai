import { beforeEach, expect, it, vi } from 'vitest';
import { AuthorizationAccessError } from '@salesmora/data';
import WorkspaceHelpPage from './page';

const mocks = vi.hoisted(() => ({ session: vi.fn(), find: vi.fn(), authorize: vi.fn(), chat: vi.fn(), capabilities: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => { throw Error(path); },
  notFound: () => { throw Error('not found'); },
}));
vi.mock('../../../server/auth/auth', () => ({ auth: {} }));
vi.mock('../../../server/auth/session', () => ({ getSession: mocks.session }));
vi.mock('../../../server/workspaces/store', () => ({ findWorkspace: mocks.find }));
vi.mock('../../../server/authorization/permissions', () => ({
  workspaceAuthorization: mocks.authorize,
  workspaceCapabilities: mocks.capabilities,
  workspaceNavigationPages: async () => ['home'],
}));
vi.mock('@salesmora/data', () => ({ AuthorizationAccessError: class extends Error {} }));
vi.mock('../../../server/chat/config', () => ({ workspaceChatAvailable: mocks.chat }));
vi.mock('../../../features/workspace/workspace-shell/workspace-shell', () => ({ WorkspaceShell: () => null }));
vi.mock('../../../features/help/help-page/help-route', () => ({ HelpRoute: () => null }));

const workspaceId = '00000000-0000-4000-8000-000000000001';
const render = (workspace?: string | string[]) => WorkspaceHelpPage({ searchParams: Promise.resolve({ workspace }) });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ user: { id: 'viewer', name: 'Viewer', email: 'viewer@example.test' } });
  mocks.find.mockResolvedValue({ id: workspaceId, businessName: 'Example' });
  mocks.authorize.mockResolvedValue({ membership: { role: 'field' } });
  mocks.capabilities.mockReturnValue({ assistant: true });
  mocks.chat.mockResolvedValue(true);
});

it('requires a signed-in user before any workspace lookup', async () => {
  mocks.session.mockResolvedValue(null);
  await expect(render()).rejects.toThrow('/login');
  expect(mocks.find).not.toHaveBeenCalled();
});

it('rejects malformed or duplicate workspace selections before lookup', async () => {
  await expect(render('bad')).rejects.toThrow('not found');
  await expect(render([workspaceId, workspaceId])).rejects.toThrow('not found');
  expect(mocks.find).not.toHaveBeenCalled();
});

it('denies inaccessible selections and directs users without a workspace to setup', async () => {
  mocks.find.mockResolvedValue(undefined);
  await expect(render(workspaceId)).rejects.toThrow('not found');
  await expect(render()).rejects.toThrow('/setup');
  expect(mocks.authorize).not.toHaveBeenCalled();
});

it('reauthorizes membership and propagates unexpected failures', async () => {
  mocks.authorize.mockRejectedValueOnce(new AuthorizationAccessError());
  await expect(render(workspaceId)).rejects.toThrow('not found');
  mocks.authorize.mockRejectedValueOnce(Error('Database unavailable'));
  await expect(render(workspaceId)).rejects.toThrow('Database unavailable');
});

it('renders for an authorized member without enabling the floating assistant', async () => {
  const page = await render(workspaceId);
  expect(mocks.find).toHaveBeenCalledWith('viewer', workspaceId);
  expect(mocks.authorize).toHaveBeenCalledWith('viewer', workspaceId);
  expect(page.props.workspaceId).toBe(workspaceId);
  expect(page.props.currentPage).toBeNull();
  expect(page.props.assistantAvailable).not.toBe(true);
  expect(page.props.children.props.chatEnabled).toBe(true);
});

it('keeps sending disabled when assistant permission or workspace chat is unavailable', async () => {
  mocks.capabilities.mockReturnValue({ assistant: false });
  expect((await render(workspaceId)).props.children.props.chatEnabled).toBe(false);
  expect(mocks.chat).not.toHaveBeenCalled();
  mocks.capabilities.mockReturnValue({ assistant: true });
  mocks.chat.mockResolvedValue(false);
  expect((await render(workspaceId)).props.children.props.chatEnabled).toBe(false);
});
