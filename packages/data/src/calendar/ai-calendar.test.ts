import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { permissionIds, type AIReadAuthority, type PermissionId, type WorkspaceRole } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAITodayJobVisits } from './read';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const authority: AIReadAuthority = {
  sub: 'member', workspace, grants: { 'leads.read': 'workspace', 'jobs.read': 'workspace', 'calendar.read': 'workspace' },
};

function useWorkspaceRead(role: WorkspaceRole, enabledPermissions: readonly PermissionId[] = permissionIds) {
  authorizeRead.mockImplementation((_, identity, _enabled, read) => read(db, {
    ...identity, ownerUserId: 'owner', membership: { ...identity, role }, enabledPermissions,
    policy: createDefaultWorkspacePolicy(workspace),
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it.each(['calendar.read', 'jobs.read'] as const)('requires signed and current %s access before querying a schedule', async permission => {
  const signed = { ...authority, grants: { ...authority.grants, [permission]: undefined } };
  await expect(readAITodayJobVisits(db, signed, permissionIds)).rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();
  useWorkspaceRead('office', permissionIds.filter(id => id !== permission));
  const runner = vi.spyOn(db.client, 'runner');
  await expect(readAITodayJobVisits(db, authority, permissionIds)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it.each([
  ['office', 'workspace', 'workspace', 11],
  ['field', 'own_assigned', 'assigned', 0],
] as const)('reads only today’s assigned Job visits for %s', async (role, calendarGrant, jobGrant, count) => {
  useWorkspaceRead(role);
  const date = '2026-12-17';
  const timezone = 'America/Los_Angeles';
  const mockedRows = Array.from({ length: count }, (_, index) => ({
    visitId: `visit-${index}`, arrivalWindow: index < 4 ? '08:00-10:00' : null, jobNumber: index + 9999,
    customerName: 'private',
  }));
  const runner = vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      if (sql.includes('from "workspaces"')) {
        expect(bindings).toEqual([workspace, 1]);
        return { timezone };
      }
      if (sql.includes('current_timestamp AT TIME ZONE')) {
        expect(bindings).toEqual([timezone]);
        return { rows: [{ today: date }] };
      }
      expect(sql).toContain('select "v"."id" as "visitId", "v"."arrivalWindow", min(j."jobNumber") as "jobNumber"');
      expect(sql).toContain('"r"."workspaceId" = "j"."workspaceId" and "r"."jobId" = "j"."id"');
      expect(sql).toContain('"v"."workspaceId" = "r"."workspaceId" and "v"."id" = "r"."visitId"');
      expect(sql).toContain('"j"."workspaceId" = ? and "r"."endedAt" is null and "j"."status" not in (?, ?)');
      expect(sql).toContain('j."primaryOwnerId"');
      expect(sql).toContain('jt."workspaceId"=j."workspaceId" AND jt."jobId"=j.id');
      expect(sql).toContain('"v"."scheduledDate" = ? group by "v"."id", "v"."arrivalWindow"');
      expect(sql).toContain('order by "v"."arrivalWindow" asc nulls last, "v"."id" asc limit ?');
      expect(sql).not.toMatch(/workOrders|customerName|location|unscheduled/);
      expect(bindings).toEqual([workspace, 'completed', 'canceled', 'member', date, 11]);
      return mockedRows;
    },
  }));
  const signed = { ...authority, grants: { ...authority.grants, 'calendar.read': calendarGrant, 'jobs.read': jobGrant } };
  await expect(readAITodayJobVisits(db, signed, permissionIds)).resolves.toEqual({
    date, timezone, hasMore: count > 10,
    visits: mockedRows.slice(0, 10).map(({ visitId, arrivalWindow, jobNumber }) => ({ visitId, arrivalWindow, jobNumber: `J-${jobNumber}` })),
  });
  expect(runner).toHaveBeenCalledTimes(3);
  expect(authorizeRead).toHaveBeenCalledWith(db, { workspaceId: workspace, userId: 'member' }, permissionIds, expect.any(Function));
});
