import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { permissionIds, type AIReadAuthority } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAIWebsiteCaptureSources } from './store';

const currentRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (original) => ({
  ...await original<typeof import('../authorization/store')>(), withCurrentWorkspaceRead: currentRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const otherWorkspace = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  workspace, sub: 'field-member', grants: { 'leads.read': 'assigned', 'leadCapture.read': 'workspace' },
};

function fieldPolicy(customGrant: boolean) {
  currentRead.mockImplementation((_, identity, enabledPermissions, read) => {
    const policy = createDefaultWorkspacePolicy(identity.workspaceId);
    if (customGrant) policy.grants.push({ role: 'field', permission: 'leadCapture.read', scope: 'workspace' });
    return read(db, { ...identity, ownerUserId: 'owner', membership: { ...identity, role: 'field' }, enabledPermissions, policy });
  });
}

afterEach(() => {
  currentRead.mockReset();
  vi.restoreAllMocks();
});

it('requires signed and current read access before querying sources', async () => {
  await expect(readAIWebsiteCaptureSources(db, { ...authority, grants: { 'leads.read': 'assigned' } }, permissionIds))
    .rejects.toThrow(AuthorizationAccessError);
  expect(currentRead).not.toHaveBeenCalled();
  const runner = vi.spyOn(db.client, 'runner');
  fieldPolicy(false);
  await expect(readAIWebsiteCaptureSources(db, authority, permissionIds)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it('bounds the website-only projection to the connected workspace with a custom Field grant', async () => {
  fieldPolicy(true);
  const statuses = ['draft', 'active', 'paused', 'scheduled'] as const;
  const sources = Array.from({ length: 11 }, (_, index) => ({ name: 'Website ' + index, status: statuses[index % statuses.length] }));
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toMatch(/^select "name", "status" from "captureSources"/);
      expect(sql).toContain('where "workspaceId" = ? and not "status" = ? and "type" = ?');
      expect(sql).toContain('order by "updatedAt" desc, "id" desc limit ?');
      expect(bindings.slice(1)).toEqual(['archived', 'website', 11]);
      return bindings[0] === workspace ? sources : [];
    },
  }));
  await expect(readAIWebsiteCaptureSources(db, authority, permissionIds)).resolves.toEqual({ sources: sources.slice(0, 10), hasMore: true });
  await expect(readAIWebsiteCaptureSources(db, { ...authority, workspace: otherWorkspace }, permissionIds))
    .resolves.toEqual({ sources: [], hasMore: false });
});
