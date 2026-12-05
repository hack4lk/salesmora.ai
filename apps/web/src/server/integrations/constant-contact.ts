import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { constantContactSettingsCommand } from '@salesmora/contracts';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, workspaceEntitlements, type Knex, type WorkspaceIdentity } from '@salesmora/data';
import { constantContactConfig, ConstantContactProviderError, exchangeConstantContactCode, listConstantContactDestinations,
  newConstantContactAttempt, readConstantContactList,
  sealConstantContactCredential, type ConstantContactAttempt, type ConstantContactConfig } from '@salesmora/data/integrations/constant-contact';
import { constantContactAccessToken, constantContactConnections as table,
  type ConstantContactConnection } from '@salesmora/data/integrations/constant-contact-connection';
import { constantContactEnrollmentConfig } from '@salesmora/data/integrations/constant-contact-enrollments';
import { authorize } from '@salesmora/domain';
import type { IntegrationSetupState } from '../../features/integrations/integration-setup-drawer/integration-setup-drawer';
import { enabledPermissions } from '../authorization/permissions';
import { database } from '../workspaces/store';

export function constantContactConnection(trx: Knex.Transaction, workspaceId: string) {
  return trx<ConstantContactConnection>(table).where({ workspaceId }).first();
}

export const constantContactCookie = (config: ConstantContactConfig) =>
  config.origin.startsWith('https:') ? '__Host-salesmora-constant-contact' : 'salesmora-constant-contact';
export const constantContactCookieOptions = (config: ConstantContactConfig) => ({
  httpOnly: true, secure: config.origin.startsWith('https:'), sameSite: 'lax' as const, path: '/', maxAge: 600,
});

function requireConfig() {
  const config = constantContactConfig(process.env);
  if (!config) throw new AuthorizationAccessError();
  return config;
}

function authorizedSettings<T>(identity: WorkspaceIdentity, paid: boolean, run: (trx: Knex.Transaction) => Promise<T>) {
  return withCurrentWorkspaceMutation(database(), identity, enabledPermissions, async (trx, context) => {
    if (!authorize(context, { permission: 'integrations.manage' }).allowed ||
      (paid && (await workspaceEntitlements(trx, identity.workspaceId)).plan.id === 'free')) throw new AuthorizationAccessError();
    return run(trx);
  });
}

export async function beginConstantContactConnection(identity: WorkspaceIdentity, sessionId: string) {
  const config = requireConfig();
  const revision = await authorizedSettings(identity, true, async trx =>
    (await constantContactConnection(trx, identity.workspaceId))?.revision ?? null);
  const attempt = newConstantContactAttempt(config, identity.workspaceId, sessionId, revision);
  (await cookies()).set(constantContactCookie(config), attempt.envelope, constantContactCookieOptions(config));
  return attempt.url;
}

export async function completeConstantContactConnection(userId: string, attempt: ConstantContactAttempt, code: string, config: ConstantContactConfig) {
  const { workspaceId } = attempt;
  await authorizedSettings({ userId, workspaceId }, true, async trx => {
    const current = await constantContactConnection(trx, workspaceId);
    if ((current?.revision ?? null) !== attempt.revision) throw new AuthorizationAccessError();
    const credential = await exchangeConstantContactCode(config, code);
    await trx(table).insert({ workspaceId, revision: randomUUID(),
      credential: sealConstantContactCredential(config, workspaceId, credential), listId: null, listName: null, trigger: null, enabled: false,
    }).onConflict('workspaceId').merge();
  });
}

/** Commit a rotated token before the independent list request can fail. */
function accessToken(identity: WorkspaceIdentity, config: ConstantContactConfig, expected?: string) {
  const { workspaceId } = identity;
  return authorizedSettings(identity, true, async trx => {
    const row = await constantContactConnection(trx, workspaceId);
    if (!row || (expected && row.revision !== expected)) throw new AuthorizationAccessError();
    return constantContactAccessToken(trx, config, row);
  });
}

export async function constantContactSetupState(config: ConstantContactConfig, identity: WorkspaceIdentity,
  row: ConstantContactConnection | undefined, canManage: boolean, paid: boolean): Promise<IntegrationSetupState> {
  const setupOnly = !constantContactEnrollmentConfig(process.env);
  if (!row) return { status: 'disconnected', setupOnly };
  const listAccess = canManage && paid;
  const hasConfiguration = !!row.listId;
  let status: IntegrationSetupState['status'] = 'incomplete';
  if (hasConfiguration) status = setupOnly ? 'setup-saved' : row.enabled ? 'enabled' : 'disabled';
  let destinations = row.listId && row.listName ? [{ id: 'saved', label: row.listName }] : [];
  let setupError = false;
  if (listAccess) {
    try {
      const access = await accessToken(identity, config, row.revision);
      destinations = await listConstantContactDestinations(access.token);
      if (row.listId && !destinations.some(list => list.id === row.listId)) status = 'incomplete';
    } catch (error) {
      destinations = [];
      if (error instanceof ConstantContactProviderError && (error.status === 401 || error.status === 403)) status = 'reconnect';
      else setupError = true;
    }
  }
  return {
    status, setupOnly, hasConfiguration, setupError, account: { label: 'Constant Contact' }, destinations,
    values: { destinationId: listAccess ? row.listId ?? undefined : destinations[0]?.id, trigger: row.trigger ?? undefined },
  };
}

export async function updateConstantContactSettings(identity: WorkspaceIdentity, input: unknown) {
  const config = requireConfig();
  const action = constantContactSettingsCommand.parse(input);
  const { workspaceId } = identity;
  if (action.type === 'disconnect') {
    await authorizedSettings(identity, false, trx => trx(table).where({ workspaceId }).delete());
    return;
  }
  if (action.type === 'disable') {
    await authorizedSettings(identity, false, trx => trx(table).where({ workspaceId, enabled: true })
      .update({ enabled: false, revision: randomUUID() }));
    return;
  }
  if (action.type === 'enable' && !constantContactEnrollmentConfig(process.env)) throw new AuthorizationAccessError();
  const access = await accessToken(identity, config);
  const listId = action.values.destinationId;
  const listName = await readConstantContactList(access.token, listId);
  if (action.type === 'save' || action.type === 'enable') await authorizedSettings(identity, true, async trx => {
    const current = await constantContactConnection(trx, workspaceId);
    if (current?.revision !== access.revision) throw new AuthorizationAccessError();
    const enabled = action.type === 'enable' || current.enabled;
    const changed = current.listId !== listId || current.trigger !== action.values.trigger || current.enabled !== enabled;
    const updated = await trx(table).where({ workspaceId, revision: access.revision }).update({
      listId, listName, trigger: action.values.trigger, enabled, ...(changed ? { revision: randomUUID() } : {}),
    });
    if (updated !== 1) throw new AuthorizationAccessError();
  });
}
