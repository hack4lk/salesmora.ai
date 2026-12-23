import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { aiMaterialLookupSchema, permissionIds, type AIReadAuthority, type WorkspaceRole } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { lookupAIMaterial } from './store';

const authorizeRead = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (importOriginal) => ({
  ...await importOriginal<typeof import('../authorization/store')>(),
  withCurrentWorkspaceRead: authorizeRead,
}));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const secondWorkspace = '40000000-0000-4000-8000-000000000002';
const authority: AIReadAuthority = {
  sub: 'member', workspace, grants: { 'leads.read': 'assigned', 'materials.read': 'enabled' },
};
const input = aiMaterialLookupSchema.parse({ sku: ' cp-12 ' });

function useWorkspaceRead(role: WorkspaceRole, allow = true) {
  authorizeRead.mockImplementation((_, identity, enabledPermissions, read) => {
    const policy = createDefaultWorkspacePolicy(identity.workspaceId);
    if (!allow) policy.grants = policy.grants.filter(grant => grant.role !== role || grant.permission !== 'materials.read');
    return read(db, {
      ...identity,
      ownerUserId: role === 'owner' ? identity.userId : 'owner',
      membership: { ...identity, role },
      enabledPermissions,
      policy,
    });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  authorizeRead.mockReset();
});

it('requires a signed grant and current catalog policy before querying', async () => {
  await expect(lookupAIMaterial(db, { ...authority, grants: { 'leads.read': 'assigned' } }, permissionIds, input))
    .rejects.toThrow(AuthorizationAccessError);
  expect(authorizeRead).not.toHaveBeenCalled();

  useWorkspaceRead('field', false);
  const runner = vi.spyOn(db.client, 'runner');
  await expect(lookupAIMaterial(db, authority, permissionIds, input)).rejects.toThrow(AuthorizationAccessError);
  expect(runner).not.toHaveBeenCalled();
});

it.each(['owner', 'admin', 'office', 'field'] as const)('looks up one active SKU within the connected workspace for %s', async role => {
  useWorkspaceRead(role);
  const material = { name: 'Copper pipe', sku: 'CP-12', unit: 'ft' };
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toMatch(/^select "m"\."name", "m"\."sku", "m"\."unit" from "materialCatalog" as "m"/);
      expect(sql).toContain('where "m"."workspaceId" = ? and "m"."status" = ? and "m"."archivedAt" is null');
      expect(sql).toContain("m.sku <> '' and lower(m.sku) = lower(?) limit ?");
      expect(bindings.slice(1)).toEqual(['active', 'cp-12', 1]);
      expect([workspace, secondWorkspace]).toContain(bindings[0]);
      return bindings[0] === workspace ? material : { ...material, name: 'Other catalog pipe' };
    },
  }));
  await expect(lookupAIMaterial(db, authority, permissionIds, input)).resolves.toEqual(material);
  expect(authorizeRead).toHaveBeenCalledWith(db, { userId: authority.sub, workspaceId: workspace }, permissionIds, expect.any(Function));
  await expect(lookupAIMaterial(db, { ...authority, workspace: secondWorkspace }, permissionIds, input))
    .resolves.toEqual({ ...material, name: 'Other catalog pipe' });
});

it('uses literal SKU equality and denies an unavailable match', async () => {
  useWorkspaceRead('office');
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toContain('lower(m.sku) = lower(?)');
      expect(bindings).toEqual([workspace, 'active', 'CP-%_', 1]);
      return undefined;
    },
  }));
  await expect(lookupAIMaterial(db, authority, permissionIds, { sku: 'CP-%_' })).rejects.toThrow(AuthorizationAccessError);
});
