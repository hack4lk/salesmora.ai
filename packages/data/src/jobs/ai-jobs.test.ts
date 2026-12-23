import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { aiJobLookupSchema, permissionIds, type AIReadAuthority, type PermissionId, type WorkspaceRole } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { lookupAIJob } from './store';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const id = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  sub: 'member', workspace, grants: { 'leads.read': 'assigned', 'jobs.read': 'workspace' },
};
const input = aiJobLookupSchema.parse({ jobNumber: 'j-10042' });

function useWorkspaceRead(role: WorkspaceRole, enabledPermissions: readonly PermissionId[] = permissionIds) {
  authorizeRead.mockImplementation((_, identity, _enabled, read) => read(db, {
    ...identity,
    ownerUserId: 'owner',
    membership: { ...identity, role },
    enabledPermissions,
    policy: createDefaultWorkspacePolicy(workspace),
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it('requires both a signed Jobs grant and current Jobs authorization', async () => {
  await expect(lookupAIJob(db, { ...authority, grants: { 'leads.read': 'assigned' } }, permissionIds, input))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();
  useWorkspaceRead('office', permissionIds.filter(permission => permission !== 'jobs.read'));
  const runner = vi.spyOn(db.client, 'runner');
  await expect(lookupAIJob(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it.each(['in-progress', 'completed', 'canceled'])('reads only the current %s status for an exact number in the connected workspace', async status => {
  useWorkspaceRead('office');
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toBe('select "j"."id", "j"."jobNumber", "j"."status" from "jobs" as "j" where "j"."workspaceId" = ? and "j"."jobNumber" = ? limit ?');
      expect(bindings).toEqual([workspace, 10042, 1]);
      return { id, jobNumber: 10042, status };
    },
  }));
  await expect(lookupAIJob(db, authority, permissionIds, input)).resolves.toEqual({ id, number: 'J-10042', status });
  expect(authorizeRead).toHaveBeenCalledWith(db, { workspaceId: workspace, userId: 'member' }, permissionIds, expect.any(Function));
});

it.each([
  ['workspace', 'field'],
  ['assigned', 'office'],
] as const)('requires a current owner or team match for signed %s and current %s access', async (grant, role) => {
  useWorkspaceRead(role);
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('where "j"."workspaceId" = ? and ("j"."primaryOwnerId" = ? or exists');
      expect(sql).toContain('jt."workspaceId" = j."workspaceId" AND jt."jobId" = j.id');
      expect(sql).toContain('"jt"."userId" = ?)) and "j"."jobNumber" = ?');
      expect(bindings).toEqual([workspace, 'member', 'member', 10042, 1]);
      return undefined;
    },
  }));
  const signed = { ...authority, grants: { ...authority.grants, 'jobs.read': grant } };
  await expect(lookupAIJob(db, signed, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
});
