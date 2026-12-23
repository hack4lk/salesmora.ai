import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { permissionIds, type AIReadAuthority, type WorkspaceRole } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAIPausedWorkflows } from './store';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const otherWorkspace = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  sub: 'member', workspace, grants: { 'leads.read': 'workspace', 'workflows.read': 'enabled' },
};

function useWorkspaceRead(role: WorkspaceRole, allow = true) {
  authorizeRead.mockImplementation((_, identity, enabledPermissions, read) => {
    const policy = createDefaultWorkspacePolicy(identity.workspaceId);
    if (!allow) policy.grants = policy.grants.filter(grant => grant.role !== role || grant.permission !== 'workflows.read');
    return read(db, {
      ...identity,
      ownerUserId: role === 'owner' ? identity.userId : 'owner',
      membership: { ...identity, role },
      enabledPermissions,
      policy,
    });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it('requires a signed Workflows grant before loading workspace authorization', async () => {
  await expect(readAIPausedWorkflows(db, { ...authority, grants: { 'leads.read': 'workspace' } }, permissionIds))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();
});

it.each([{ role: 'office', allow: false }, { role: 'field', allow: true }] as const)(
  'denies $role without current catalog access even with a signed grant', async ({ role, allow }) => {
    useWorkspaceRead(role, allow);
    const runner = vi.spyOn(db.client, 'runner');
    await expect(readAIPausedWorkflows(db, authority, permissionIds)).rejects.toThrow(AuthorizationAccessError);
    expect(runner).not.toHaveBeenCalled();
  },
);

it.each(['owner', 'admin', 'office'] as const)('limits the paused list to the connected workspace for %s', async role => {
  useWorkspaceRead(role);
  const names = [' Duplicate ', 'Duplicate', ...Array.from({ length: 9 }, (_, index) => `Paused ${index + 1}`)];
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toMatch(/^select "w"\."name" from "workflows" as "w"/);
      expect(sql).toContain('where "w"."workspaceId" = ? and "w"."deletedAt" is null and "w"."status" = ?');
      expect(sql).toContain('order by lower(btrim(w.name)) asc, w.id asc limit ?');
      expect(bindings.slice(1)).toEqual(['paused', 11]);
      expect([workspace, otherWorkspace]).toContain(bindings[0]);
      return bindings[0] === workspace ? names.map(name => ({ name })) : [];
    },
  }));
  await expect(readAIPausedWorkflows(db, authority, permissionIds)).resolves.toEqual({
    workflowNames: names.slice(0, 10).map(name => name.trim()), hasMore: true,
  });
  expect(authorizeRead).toHaveBeenCalledWith(db, { userId: authority.sub, workspaceId: workspace }, permissionIds, expect.any(Function));
  await expect(readAIPausedWorkflows(db, { ...authority, workspace: otherWorkspace }, permissionIds)).resolves.toEqual({
    workflowNames: [], hasMore: false,
  });
});
