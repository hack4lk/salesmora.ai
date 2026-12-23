import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { permissionIds, type AIReadAuthority, type WorkspaceRole } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAIHomeJobAttentionCount } from './read';

const currentRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (original) => ({
  ...await original<typeof import('../authorization/store')>(), withCurrentWorkspaceRead: currentRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const otherWorkspace = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  workspace, sub: 'member', grants: { 'leads.read': 'workspace', 'jobs.read': 'workspace', 'home.access': 'workspace' },
};
const date = '2026-12-18';

function currentPolicy(role: WorkspaceRole, jobScope: 'assigned' | 'workspace') {
  currentRead.mockImplementation((_, identity, enabledPermissions, read) => {
    const policy = createDefaultWorkspacePolicy(identity.workspaceId);
    if (role === 'admin' && jobScope === 'assigned') {
      policy.grants = policy.grants.filter(grant => grant.role !== role || !grant.permission.startsWith('jobs.'));
      policy.grants.push({ role, permission: 'jobs.read', scope: 'assigned' });
      // Use the valid assigned Jobs policy of the Field role for dependent permissions.
      policy.grants = policy.grants.filter(grant => grant.role !== role || !['calendar.read', 'activity.export'].includes(grant.permission));
    }
    if (role === 'field' && jobScope === 'workspace') {
      const grant = policy.grants.find(grant => grant.role === role && grant.permission === 'jobs.read');
      if (grant) grant.scope = 'workspace';
    }
    return read(db, { ...identity, ownerUserId: 'owner', membership: { ...identity, role }, enabledPermissions, policy });
  });
}

function countRows(assigned: boolean) {
  return vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      if (sql.includes('from "workspaces"')) {
        expect(sql).toContain('CURRENT_TIMESTAMP AT TIME ZONE timezone');
        return { timezone: 'America/New_York', today: date };
      }
      expect(sql).toMatch(/^select count\(\*\) as "attention" from "jobs" as "j"/);
      expect(sql).toContain('where "j"."workspaceId" = ?');
      expect(sql.includes('"j"."primaryOwnerId" = ?')).toBe(assigned);
      expect(sql.includes('"jobTeamMembers"')).toBe(assigned);
      expect(sql).toContain('and (j."completionDeadline" < ?::date OR j.status IN (\'waiting\',\'needs-scheduling\'))');
      expect(bindings.slice(-6)).toEqual(['needs-scheduling', 'scheduled', 'in-progress', 'waiting', date, 1]);
      return { attention: bindings[0] === workspace ? '3' : '0' };
    },
  }));
}

afterEach(() => { vi.restoreAllMocks(); currentRead.mockReset(); });

it('requires both signed and current reads before querying', async () => {
  for (const permission of ['home.access', 'jobs.read'] as const) {
    const grants = { ...authority.grants, [permission]: undefined };
    await expect(readAIHomeJobAttentionCount(db, { ...authority, grants }, permissionIds)).rejects.toThrow(AuthorizationAccessError);
  }
  expect(currentRead).not.toHaveBeenCalled();
  const runner = vi.spyOn(db.client, 'runner');
  currentPolicy('admin', 'workspace');
  for (const permission of ['home.access', 'jobs.read'] as const) {
    await expect(readAIHomeJobAttentionCount(db, authority, permissionIds.filter(id => id !== permission)))
      .rejects.toThrow(AuthorizationAccessError);
  }
  expect(runner).not.toHaveBeenCalled();
});

it('uses the connected workspace and counts only the Home attention cohort', async () => {
  currentPolicy('admin', 'workspace');
  const runner = countRows(false);
  await expect(readAIHomeJobAttentionCount(db, authority, permissionIds)).resolves.toEqual({ attention: 3, date, scope: 'workspace' });
  await expect(readAIHomeJobAttentionCount(db, { ...authority, workspace: otherWorkspace }, permissionIds))
    .resolves.toEqual({ attention: 0, date, scope: 'workspace' });
  expect(runner).toHaveBeenCalledTimes(4);
});

it('preserves signed narrowing and the current Field visibility rule', async () => {
  countRows(true);
  currentPolicy('admin', 'workspace');
  for (const permission of ['home.access', 'jobs.read'] as const) {
    const grants = { ...authority.grants, [permission]: 'assigned' as const };
    await expect(readAIHomeJobAttentionCount(db, { ...authority, grants }, permissionIds)).resolves.toMatchObject({ scope: 'assigned' });
  }
  currentPolicy('admin', 'assigned');
  await expect(readAIHomeJobAttentionCount(db, authority, permissionIds)).resolves.toMatchObject({ scope: 'assigned' });
  currentPolicy('field', 'workspace');
  await expect(readAIHomeJobAttentionCount(db, authority, permissionIds)).resolves.toMatchObject({ scope: 'assigned' });
});
