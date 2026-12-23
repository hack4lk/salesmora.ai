import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { permissionIds, type AIReadAuthority } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAIActiveServices } from './store';

const currentRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async original => ({
  ...await original<typeof import('../authorization/store')>(), withCurrentWorkspaceRead: currentRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const otherWorkspace = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  workspace, sub: 'member', grants: { 'leads.read': 'assigned', 'settings.business.read': 'enabled' },
};

function fieldPolicy(allowed: boolean) {
  currentRead.mockImplementation((_, identity, enabledPermissions, read) => {
    const policy = createDefaultWorkspacePolicy(identity.workspaceId);
    if (allowed) policy.grants.push({ role: 'field', permission: 'settings.business.read', scope: 'enabled' });
    return read(db, { ...identity, ownerUserId: 'owner', membership: { ...identity, role: 'field' }, enabledPermissions, policy });
  });
}

afterEach(() => { vi.restoreAllMocks(); currentRead.mockReset(); });

it('denies absent signed or current Settings read before querying', async () => {
  await expect(readAIActiveServices(db, { ...authority, grants: { 'leads.read': 'assigned' } }, permissionIds))
    .rejects.toThrow(AuthorizationAccessError);
  expect(currentRead).not.toHaveBeenCalled();
  const runner = vi.spyOn(db.client, 'runner');
  fieldPolicy(false);
  await expect(readAIActiveServices(db, authority, permissionIds)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it('reads only ordered active names within the connected workspace and caps the result', async () => {
  fieldPolicy(true);
  const serviceNames = Array.from({ length: 11 }, (_, index) => 'Service ' + String(index).padStart(2, '0'));
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toBe('select "name" from "workspaceServices" where "workspaceId" = ? and "archivedAt" is null order by "name" asc, "id" asc limit ?');
      expect(bindings[1]).toBe(11);
      return bindings[0] === workspace ? serviceNames.map(name => ({ name })) : [];
    },
  }));
  await expect(readAIActiveServices(db, authority, permissionIds)).resolves.toEqual({ serviceNames: serviceNames.slice(0, 10), hasMore: true });
  await expect(readAIActiveServices(db, { ...authority, workspace: otherWorkspace }, permissionIds))
    .resolves.toEqual({ serviceNames: [], hasMore: false });
});
