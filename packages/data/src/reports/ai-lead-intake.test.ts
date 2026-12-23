import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { permissionIds, type AIReadAuthority, type PermissionId, type WorkspacePolicy } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAILeadIntakeTotal } from './leads';

const currentRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: currentRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const otherWorkspace = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  sub: 'member', workspace, grants: { 'leads.read': 'workspace', 'reports.read': 'workspace', 'leads.archive': 'workspace' },
};

function mockRead(change?: (policy: WorkspacePolicy) => void) {
  currentRead.mockImplementation((_, identity, enabledPermissions, read) => {
    const policy = createDefaultWorkspacePolicy(identity.workspaceId);
    change?.(policy);
    return read(db, {
      ...identity, ownerUserId: 'owner', membership: { ...identity, role: 'admin' }, enabledPermissions, policy,
    });
  });
}

function setAccess(policy: WorkspacePolicy, permission: PermissionId, scope?: 'workspace' | 'assigned') {
  policy.grants = policy.grants.filter(grant => grant.role !== 'admin' || grant.permission !== permission);
  if (scope) policy.grants.push({ role: 'admin', permission, scope });
}

function mockCount(expectedWorkspace: string, assigned: boolean, includeArchive: boolean) {
  return vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      if (sql.includes('from "workspaces"')) {
        expect(bindings).toEqual([expectedWorkspace, 1]);
        return { timezone: 'America/New_York' };
      }
      if (sql === 'SELECT CURRENT_TIMESTAMP AS "asOf"') return { rows: [{ asOf: new Date('2026-12-01T03:00:00Z') }] };
      expect(sql).toMatch(/^select count\("l"\."id"\) as "count" from "leads" as "l"/);
      expect(sql).toContain('where "l"."workspaceId" = ?');
      expect(sql).toContain('l."createdAt" >= (?::date::timestamp AT TIME ZONE ?)');
      expect(sql).toContain('l."createdAt" < ((?::date + 1)::timestamp AT TIME ZONE ?)');
      expect(sql.includes('"l"."archivedAt" is null')).toBe(!includeArchive);
      expect(sql.includes('"l"."ownerId" = ?')).toBe(assigned);
      expect(bindings[0]).toBe(expectedWorkspace);
      if (assigned) expect(bindings.slice(1, -5)).toEqual(expect.arrayContaining([authority.sub]));
      expect(bindings.slice(-5)).toEqual(['2026-11-01', 'America/New_York', '2026-11-30', 'America/New_York', 1]);
      return { count: expectedWorkspace === workspace ? '4' : '0' };
    },
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  currentRead.mockReset();
});

it('requires the signed Reports grant before checking current authority', async () => {
  await expect(readAILeadIntakeTotal(db, { ...authority, grants: { 'leads.read': 'workspace' } }, permissionIds))
    .rejects.toThrow(AuthorizationAccessError);
  expect(currentRead).not.toHaveBeenCalled();
});

it.each(['reports.read', 'leads.read'] as const)('denies a stale grant after current %s is removed', async permission => {
  mockRead(policy => setAccess(policy, permission));
  const runner = vi.spyOn(db.client, 'runner');
  await expect(readAILeadIntakeTotal(db, authority, permissionIds)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it('counts only the connected workspace over thirty local dates with no evidence projection', async () => {
  mockRead();
  const period = { from: '2026-11-01', to: '2026-11-30' };
  const runner = mockCount(workspace, false, true);
  await expect(readAILeadIntakeTotal(db, authority, permissionIds)).resolves.toEqual({
    total: 4, period, scope: 'workspace', archiveVisibility: 'included',
  });
  expect(runner).toHaveBeenCalledTimes(3);
  mockCount(otherWorkspace, false, true);
  await expect(readAILeadIntakeTotal(db, { ...authority, workspace: otherWorkspace }, permissionIds)).resolves.toEqual({
    total: 0, period, scope: 'workspace', archiveVisibility: 'included',
  });
});

it.each(['reports.read', 'leads.read'] as const)('enforces either direction of signed and current %s narrowing', async permission => {
  mockRead();
  mockCount(workspace, true, true);
  const narrowed = { ...authority, grants: { ...authority.grants, [permission]: 'assigned' as const } };
  await expect(readAILeadIntakeTotal(db, narrowed, permissionIds)).resolves.toMatchObject({ scope: 'assigned' });

  mockRead(policy => {
    if (permission === 'leads.read') {
      policy.grants = policy.grants.filter(grant => grant.role !== 'admin' || !grant.permission.startsWith('leads.'));
      setAccess(policy, 'activity.export');
    }
    setAccess(policy, permission, 'assigned');
  });
  mockCount(workspace, true, permission !== 'leads.read');
  await expect(readAILeadIntakeTotal(db, authority, permissionIds)).resolves.toMatchObject({ scope: 'assigned' });
});

it('requires both signed and current permission to include archives', async () => {
  mockRead();
  mockCount(workspace, false, false);
  const grants = { 'leads.read': 'workspace', 'reports.read': 'workspace' } as const;
  await expect(readAILeadIntakeTotal(db, { ...authority, grants }, permissionIds)).resolves.toMatchObject({ archiveVisibility: 'excluded' });
  await expect(readAILeadIntakeTotal(db, authority, permissionIds.filter(permission => permission !== 'leads.archive')))
    .resolves.toMatchObject({ archiveVisibility: 'excluded' });
});
