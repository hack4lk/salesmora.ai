import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { parseAIIntakeRead, permissionIds, type AIReadAuthority, type PermissionId } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAIIntake } from './intake-store';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const itemId = '40000000-0000-4000-8000-000000000003';
const authority: AIReadAuthority = {
  sub: 'owner', workspace, grants: { 'leads.read': 'workspace', 'intake.read': 'workspace' },
};

function useWorkspaceRead(enabledPermissions: readonly PermissionId[] = permissionIds) {
  authorizeRead.mockImplementation((_, identity, _enabled, read) => read(db, {
    ...identity,
    ownerUserId: authority.sub,
    membership: { ...identity, role: 'owner' },
    enabledPermissions,
    policy: createDefaultWorkspacePolicy(workspace),
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it('requires a signed grant and current Intake Review permission before reading queue data', async () => {
  const input = parseAIIntakeRead('list_pending_intake', {});
  await expect(readAIIntake(db, { ...authority, grants: { 'leads.read': 'workspace' } }, permissionIds, input))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();

  useWorkspaceRead(permissionIds.filter(permission => permission !== 'intake.read'));
  const query = vi.spyOn(db.client, 'runner');
  await expect(readAIIntake(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(query).not.toHaveBeenCalled();
});

it('bounds the queue and projects only the review summary', async () => {
  useWorkspaceRead();
  const row = {
    id: itemId, flags: ['missing'], sourceName: 'Website', sourceType: 'website',
    receivedAt: new Date('2026-12-17T00:00:00Z'),
    configuration: { fields: [{ id: 'service', key: 'service', type: 'short_text' }] },
    answers: { service: 'Repair', contact: 'private@example.test' },
  };
  vi.spyOn(db.client, 'runner').mockImplementation((builder) => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('where "i"."workspaceId" = ? and "i"."status" = ?');
      expect(sql).toContain('order by "r"."receivedAt" desc, "i"."id" desc limit ? offset ?');
      expect(sql).not.toContain('"evidence"');
      expect(bindings).toEqual([workspace, 'awaiting', 26, 25]);
      return Array.from({ length: 26 }, () => row);
    },
  }));
  const result = await readAIIntake(db, authority, permissionIds, parseAIIntakeRead('list_pending_intake', { page: 2 }));
  const summary = {
    id: itemId, flags: ['missing'], source: { name: 'Website', type: 'website' },
    receivedAt: '2026-12-17T00:00:00.000Z', service: 'Repair',
  };
  expect(result).toEqual({ rows: Array.from({ length: 25 }, () => summary), page: 2, pageSize: 25, hasMore: true });
  expect(authorizeRead).toHaveBeenCalledWith(db, { userId: authority.sub, workspaceId: workspace }, permissionIds, expect.any(Function));
});

it('makes missing, cross-workspace and resolved items unavailable through the same detail query', async () => {
  useWorkspaceRead();
  vi.spyOn(db.client, 'runner').mockImplementation((builder) => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('where "i"."workspaceId" = ? and "i"."status" = ? and "i"."id" = ?');
      expect(bindings).toEqual([workspace, 'awaiting', itemId, 1]);
      return undefined;
    },
  }));
  await expect(readAIIntake(db, authority, permissionIds, parseAIIntakeRead('get_pending_intake', { intakeId: itemId })))
    .rejects.toThrow(AuthorizationAccessError);
});
