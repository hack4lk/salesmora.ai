import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { aiWorkOrderLookupSchema, permissionIds, type AIReadAuthority, type PermissionId, type WorkspaceRole } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { lookupAIWorkOrder } from './store';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const id = '40000000-0000-4000-8000-000000000002';
const row = {
  id, workspaceId: workspace, workOrderNumber: 10042, status: 'issued', jobId: '40000000-0000-4000-8000-000000000003',
  primaryAssigneeId: null, jobOwnerId: 'another-member', crewIds: [], jobTeamUserIds: [],
};
const input = aiWorkOrderLookupSchema.parse({ workOrderNumber: 'wo-10042' });
const authority: AIReadAuthority = { sub: 'member', workspace, grants: { 'leads.read': 'workspace', 'workorders.read': 'workspace' } };

function mockWorkspaceRead(role: WorkspaceRole, enabledPermissions: readonly PermissionId[] = permissionIds) {
  authorizeRead.mockImplementation((_, identity, _enabled, read) => read(db, {
    ...identity, ownerUserId: 'owner', membership: { ...identity, role }, enabledPermissions,
    policy: createDefaultWorkspacePolicy(workspace),
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it('requires the signed grant and the current read permission before querying a work order', async () => {
  await expect(lookupAIWorkOrder(db, { ...authority, grants: { 'leads.read': 'workspace' } }, permissionIds, input))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();
  mockWorkspaceRead('office', permissionIds.filter(id => id !== 'workorders.read'));
  const runner = vi.spyOn(db.client, 'runner');
  await expect(lookupAIWorkOrder(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it.each(['issued', 'in-progress', 'completed', 'canceled'])('projects status %s from a visible non-archived work order by exact number', async status => {
  mockWorkspaceRead('office');
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('"j"."workspaceId" = "w"."workspaceId" and "j"."id" = "w"."jobId"');
      expect(sql).toContain('where "w"."workspaceId" = ? and "w"."workOrderNumber" = ? and "w"."archivedAt" is null and not "w"."status" = ?');
      expect(sql).not.toMatch(/"w"\.\*|customerName|instructions|safetyNotes|workOrderTasks|workOrderMaterials/);
      expect(bindings).toEqual([workspace, 10042, 'draft', 1]);
      return { ...row, status, instructions: 'private' };
    },
  }));
  await expect(lookupAIWorkOrder(db, authority, permissionIds, input)).resolves.toEqual({ id, number: 'WO-10042', status });
});

it.each([
  ['workspace', 'field'],
  ['assigned_job', 'office'],
] as const)('enforces record-level assignment for signed %s and current %s access', async (grant, role) => {
  const signed = { ...authority, grants: { ...authority.grants, 'workorders.read': grant } };
  const selected = vi.fn();
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('"j"."primaryOwnerId" = ? or "w"."primaryAssigneeId" = ?');
      expect(sql).toContain('wc."workspaceId" = w."workspaceId" AND wc."workOrderId" = w.id');
      expect(sql).toContain('jt."workspaceId" = j."workspaceId" AND jt."jobId" = j.id');
      expect(bindings).toContain(10042);
      return selected();
    },
  }));
  mockWorkspaceRead(role);
  selected.mockReturnValue(row);
  await expect(lookupAIWorkOrder(db, signed, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  const parentAssignments = [{ jobOwnerId: 'member' }, { jobTeamUserIds: ['member'] }];
  for (const assignment of parentAssignments) {
    selected.mockReturnValue({ ...row, ...assignment });
    await expect(lookupAIWorkOrder(db, signed, permissionIds, input)).resolves.toMatchObject({ id });
  }
  mockWorkspaceRead(role, permissionIds.filter(permission => permission !== 'jobs.read'));
  for (const assignment of parentAssignments) {
    selected.mockReturnValue({ ...row, ...assignment });
    await expect(lookupAIWorkOrder(db, signed, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  }
  for (const assignment of [{ primaryAssigneeId: 'member' }, { crewIds: ['member'] }]) {
    selected.mockReturnValue({ ...row, ...assignment });
    await expect(lookupAIWorkOrder(db, signed, permissionIds, input)).resolves.toMatchObject({ id });
  }
});
