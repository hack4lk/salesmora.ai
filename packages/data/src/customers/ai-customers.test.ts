import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { aiCustomerLookupSchema, permissionIds, type AIReadAuthority, type PermissionId } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { lookupAICustomers } from './store';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const authority: AIReadAuthority = {
  sub: 'office', workspace, grants: { 'leads.read': 'workspace', 'customers.read': 'workspace' },
};

function useWorkspaceRead(enabledPermissions: readonly PermissionId[] = permissionIds) {
  authorizeRead.mockImplementation((_, identity, _enabled, read) => read(db, {
    ...identity,
    ownerUserId: 'owner',
    membership: { ...identity, role: 'office' },
    enabledPermissions,
    policy: createDefaultWorkspacePolicy(workspace),
  }));
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it('requires the signed directory grant and checks current permissions before querying', async () => {
  const input = aiCustomerLookupSchema.parse({ q: 'Cedar' });
  await expect(lookupAICustomers(db, { ...authority, grants: { 'leads.read': 'workspace' } }, permissionIds, input))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();

  useWorkspaceRead(permissionIds.filter(permission => permission !== 'customers.read'));
  const runner = vi.spyOn(db.client, 'runner');
  await expect(lookupAICustomers(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it('searches only selected active customer fields in the connected workspace and keeps duplicate names', async () => {
  useWorkspaceRead();
  const row = { id: 'customer', customerNumber: 8, name: 'Cedar', type: 'person', companyName: '', email: 'private@example.test' };
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('where "c"."workspaceId" = ? and "c"."archivedAt" is null');
      expect(sql).toContain('("c"."name" ilike ? or "c"."companyName" ilike ?)');
      expect(sql).toContain('order by "c"."name" asc, "c"."id" asc limit ? offset ?');
      for (const field of ['email', 'phone', 'location', 'internalNotes', 'openLeadCount']) expect(sql).not.toContain(field);
      expect(bindings).toEqual([workspace, '%Cedar\\_%', '%Cedar\\_%', 26, 25]);
      return Array.from({ length: 26 }, (_, index) => ({ ...row, id: 'customer-' + index, customerNumber: 8 + index }));
    },
  }));
  const result = await lookupAICustomers(db, authority, permissionIds, aiCustomerLookupSchema.parse({ q: 'Cedar_', page: 2 }));
  expect(result).toMatchObject({ page: 2, pageSize: 25, hasMore: true });
  expect(result.rows).toHaveLength(25);
  expect(result.rows.slice(0, 2)).toEqual([
    { id: 'customer-0', number: 'CU-0008', name: 'Cedar', type: 'person' },
    { id: 'customer-1', number: 'CU-0009', name: 'Cedar', type: 'person' },
  ]);
  expect(authorizeRead).toHaveBeenCalledWith(db, { userId: 'office', workspaceId: workspace }, permissionIds, expect.any(Function));
});

it('uses exact customer-number matching without searching names or private fields', async () => {
  useWorkspaceRead();
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('"c"."customerNumber" = ?::bigint');
      expect(sql).not.toContain('ilike');
      expect(bindings).toEqual([workspace, '0088', 26]);
      return [{ id: 'business', customerNumber: 88, name: 'Cedar', type: 'business', companyName: 'Cedar Company' }];
    },
  }));
  const result = await lookupAICustomers(db, authority, permissionIds, aiCustomerLookupSchema.parse({ q: 'cu-0088' }));
  expect(result).toEqual({
    rows: [{ id: 'business', number: 'CU-0088', name: 'Cedar', type: 'business', companyName: 'Cedar Company' }],
    page: 1, pageSize: 25, hasMore: false,
  });
});
