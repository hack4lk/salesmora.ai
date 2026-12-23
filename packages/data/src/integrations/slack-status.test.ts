import knex, { type Knex } from 'knex';
import { afterEach, expect, it, vi } from 'vitest';
import { permissionIds, type AIReadAuthority } from '@salesmora/contracts';
import { createDefaultWorkspacePolicy } from '@salesmora/domain';
import { AuthorizationAccessError } from '../authorization/store';
import { readAISlackIntegrationStatus } from './slack-status';

const currentRead = vi.hoisted(() => vi.fn());
const entitlements = vi.hoisted(() => vi.fn());
vi.mock('../authorization/store', async (original) => ({
  ...await original<typeof import('../authorization/store')>(), withCurrentWorkspaceRead: currentRead,
}));
vi.mock('../billing/entitlements', () => ({ workspaceEntitlements: entitlements }));

const db = knex({ client: 'pg' });
const workspace = '40000000-0000-4000-8000-000000000001';
const authority: AIReadAuthority = { workspace, sub: 'member', grants: { 'leads.read': 'assigned', 'integrations.read': 'enabled' } };

function context(allowed = true) {
  currentRead.mockImplementation((_, identity, enabledPermissions, read) => {
    const policy = createDefaultWorkspacePolicy(identity.workspaceId);
    if (allowed) policy.grants.push({ role: 'field', permission: 'integrations.read', scope: 'enabled' });
    return read(db, { ...identity, ownerUserId: 'owner', membership: { ...identity, role: 'field' }, enabledPermissions, policy });
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it('denies missing or revoked grants and returns unavailable without querying a connection', async () => {
  await expect(readAISlackIntegrationStatus(db, { ...authority, grants: { 'leads.read': 'assigned' } }, permissionIds, false))
    .rejects.toThrow(AuthorizationAccessError);
  expect(currentRead).not.toHaveBeenCalled();
  const runner = vi.spyOn(db.client, 'runner');
  context(false);
  await expect(readAISlackIntegrationStatus(db, authority, permissionIds, false)).rejects.toThrow(AuthorizationAccessError);
  context();
  await expect(readAISlackIntegrationStatus(db, authority, permissionIds, false)).resolves.toBe('unavailable');
  expect(runner).not.toHaveBeenCalled();
  expect(entitlements).not.toHaveBeenCalled();
});

it.each([
  ['standard', undefined, 'disconnected'],
  ['standard', { enabled: true, reconnect: false }, 'enabled'],
  ['standard', { enabled: false, reconnect: false }, 'disabled'],
  ['standard', { enabled: true, reconnect: true }, 'reconnect'],
  ['free', undefined, 'paid-plan-required'],
  ['free', { enabled: true, reconnect: true }, 'paused-by-plan'],
] as const)('reads only Slack state flags for a %s workspace', async (plan, row, status) => {
  context();
  entitlements.mockResolvedValue({ plan: { id: plan } });
  vi.spyOn(db.client, 'runner').mockImplementation(builder => ({
    run: async () => {
      const { sql, bindings } = (builder as Knex.QueryBuilder).toSQL();
      expect(sql).toMatch(/^select "enabled", "reconnect" from "workspaceSlackConnections" where "workspaceId" = \? limit \?/);
      expect(bindings).toEqual([workspace, 1]);
      return row;
    },
  }));
  await expect(readAISlackIntegrationStatus(db, authority, permissionIds, true)).resolves.toBe(status);
});
