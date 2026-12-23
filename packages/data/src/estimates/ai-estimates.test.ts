import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { aiEstimateLookupSchema, permissionIds, type AIReadAuthority, type PermissionId, type WorkspaceRole } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { lookupAIEstimate } from './read';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const id = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  sub: 'member', workspace, grants: { 'leads.read': 'assigned', 'estimates.read': 'workspace' },
};
const input = aiEstimateLookupSchema.parse({ estimateNumber: 'est-0042' });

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

it('requires both the signed grant and current estimate permission before reading', async () => {
  await expect(lookupAIEstimate(db, { ...authority, grants: { 'leads.read': 'assigned' } }, permissionIds, input))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();
  useWorkspaceRead('office', permissionIds.filter(permission => permission !== 'estimates.read'));
  const runner = vi.spyOn(db.client, 'runner');
  await expect(lookupAIEstimate(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it('looks up the latest visible revision and projects only estimate status and totals', async () => {
  useWorkspaceRead('office');
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('where "e"."workspaceId" = ? and "e"."archivedAt" is null');
      expect(sql).toContain('newer.revision > e.revision');
      expect(sql).toContain('"e"."estimateNumber" = ? limit ?');
      expect(sql).toContain('now() AT TIME ZONE w.timezone');
      expect(sql).not.toContain('scoped_job');
      for (const field of ['recipientEmail', 'serviceAddress', 'publicToken', 'internalNotes']) expect(sql).not.toContain(field);
      expect(bindings).toEqual([workspace, 'superseded', 42, 1]);
      return { id, estimateNumber: 42, revision: 2, totalCents: '18750', status: 'expired', validUntil: '2026-12-16', recipientEmail: 'private@example.test' };
    },
  }));
  await expect(lookupAIEstimate(db, authority, permissionIds, input)).resolves.toEqual({
    id, number: 'EST-0042', revision: 2, status: 'expired', totalCents: 18750, currency: 'USD', validUntil: '2026-12-16',
  });
  expect(authorizeRead).toHaveBeenCalledWith(db, { userId: 'member', workspaceId: workspace }, permissionIds, expect.any(Function));
});

it.each([
  ['workspace', 'field'],
  ['assigned_job', 'office'],
] as const)('enforces assigned-job scope for token %s and current role %s', async (granted, role) => {
  useWorkspaceRead(role);
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('"e"."parentType" = ?');
      expect(sql).toContain('"scoped_job"."primaryOwnerId" = ?');
      expect(sql).toContain('"scoped_team"."userId" = ?');
      expect(bindings).toContain('job');
      expect(bindings.filter(value => value === 'member')).toHaveLength(2);
      return undefined;
    },
  }));
  const signed = { ...authority, grants: { ...authority.grants, 'estimates.read': granted } };
  await expect(lookupAIEstimate(db, signed, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
});
