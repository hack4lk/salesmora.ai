import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { squareSettingsCommand } from '@salesmora/contracts';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, workspaceEntitlements, type Knex, type WorkspaceIdentity } from '@salesmora/data';
import {
  exchangeSquareCode, listSquareLocations, newSquareAttempt, openSquareCredential, readSquareLocation,
  readSquareMerchant, refreshSquareToken, sealSquareCredential, squareCheckoutAllowedForWorkspace, squareConfig, SquareProviderError, verifySquareCheckoutScopes,
  type SquareAttempt, type SquareConfig,
} from '@salesmora/data/integrations/square';
import { squareConnection, squareConnections as table, squareCheckouts, squareEstimateCheckouts, type SquareConnection } from '@salesmora/data/integrations/square-checkout-store';
export { squareConnection } from '@salesmora/data/integrations/square-checkout-store';
import { authorize } from '@salesmora/domain';
import type { IntegrationSetupState } from '../../features/integrations/integration-setup-drawer/integration-setup-drawer';
import { enabledPermissions } from '../authorization/permissions';
import { database } from '../workspaces/store';

export const squareCookie = (config: SquareConfig) =>
  config.origin.startsWith('https:') ? '__Host-salesmora-square' : 'salesmora-square';
export const squareCookieOptions = (config: SquareConfig) => ({
  httpOnly: true, secure: config.origin.startsWith('https:'), sameSite: 'lax' as const, path: '/', maxAge: 600,
});

function requireConfig() {
  const config = squareConfig(process.env);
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

export async function beginSquareConnection(identity: WorkspaceIdentity, sessionId: string) {
  const config = requireConfig();
  const revision = await authorizedSettings(identity, true, async trx =>
    (await squareConnection(trx, identity.workspaceId))?.revision ?? null);
  const attempt = newSquareAttempt(config, identity.workspaceId, sessionId, revision, squareCheckoutAllowedForWorkspace(process.env, identity.workspaceId));
  (await cookies()).set(squareCookie(config), attempt.envelope, squareCookieOptions(config));
  return attempt.url;
}

export async function completeSquareConnection(userId: string, attempt: SquareAttempt, code: string, config: SquareConfig) {
  const { workspaceId } = attempt;
  await authorizedSettings({ userId, workspaceId }, true, async trx => {
    const current = await squareConnection(trx, workspaceId);
    if ((current?.revision ?? null) !== attempt.revision) throw new AuthorizationAccessError();
    if (attempt.checkout !== squareCheckoutAllowedForWorkspace(process.env, workspaceId)) throw new AuthorizationAccessError();
    const credential = await exchangeSquareCode(config, code);
    if (attempt.checkout) await verifySquareCheckoutScopes(config, credential);
    const merchantName = await readSquareMerchant(config, credential);
    const sameMerchant = current?.merchantId === credential.merchantId;
    if (current && !sameMerchant && await outstandingCheckout(trx, workspaceId)) {
      throw new AuthorizationAccessError();
    }
    await trx<SquareConnection>(table).insert({
      workspaceId, revision: randomUUID(), merchantId: credential.merchantId, merchantName,
      checkoutAuthorized: attempt.checkout,
      credential: sealSquareCredential(config, workspaceId, credential),
      locationId: sameMerchant ? current.locationId : null, locationName: sameMerchant ? current.locationName : null,
    }).onConflict('workspaceId').merge();
  });
}

/** Serialize renewal with connection changes and commit it before reading locations. */
function access(identity: WorkspaceIdentity, config: SquareConfig, expectedRevision?: string) {
  const { workspaceId } = identity;
  return authorizedSettings(identity, true, async trx => {
    const row = await squareConnection(trx, workspaceId);
    if (!row || (expectedRevision && row.revision !== expectedRevision)) throw new AuthorizationAccessError();
    let credential;
    try { credential = openSquareCredential(config, workspaceId, row.credential); }
    catch { throw new SquareProviderError(401); }
    if (credential.merchantId !== row.merchantId) throw new SquareProviderError(403);
    if (credential.expiresAt <= Date.now() + 60_000) {
      credential = await refreshSquareToken(config, credential.refreshToken);
      if (credential.merchantId !== row.merchantId) throw new SquareProviderError(403);
      await trx(table).where({ workspaceId, revision: row.revision })
        .update({ credential: sealSquareCredential(config, workspaceId, credential) });
    }
    return { credential, revision: row.revision };
  });
}

export async function squareSetupState(config: SquareConfig, identity: WorkspaceIdentity, row: SquareConnection | undefined,
  canManage: boolean, paid: boolean): Promise<IntegrationSetupState> {
  const squareCheckoutAvailable = squareCheckoutAllowedForWorkspace(process.env, identity.workspaceId);
  if (!row) return { status: 'disconnected', setupOnly: true, squareCheckoutAvailable };
  const canList = canManage && paid;
  const hasConfiguration = !!row.locationId;
  const needsCheckoutConsent = squareCheckoutAvailable && !row.checkoutAuthorized;
  let status: IntegrationSetupState['status'] = 'incomplete';
  if (needsCheckoutConsent) status = 'reconnect';
  else if (hasConfiguration) status = squareCheckoutAvailable ? 'enabled' : 'setup-saved';
  let destinations = row.locationName ? [{ id: 'saved', label: row.locationName }] : [];
  let setupError = false;
  if (canList && !needsCheckoutConsent) {
    try {
      const { credential } = await access(identity, config, row.revision);
      destinations = await listSquareLocations(config, credential);
      if (row.locationId && !destinations.some(location => location.id === row.locationId)) status = 'incomplete';
    } catch (error) {
      destinations = [];
      if (error instanceof SquareProviderError && (error.status === 401 || error.status === 403)) status = 'reconnect';
      else setupError = true;
    }
  }
  return {
    status, setupOnly: true, squareCheckoutAvailable, hasConfiguration, setupError, account: { label: row.merchantName }, destinations,
    values: { destinationId: canList ? row.locationId ?? undefined : destinations[0]?.id },
  };
}

async function outstandingCheckout(trx: Knex.Transaction, workspaceId: string) {
  return await trx(squareCheckouts).where({ workspaceId, publishStarted: true }).first('invoiceId') ||
    await trx(squareEstimateCheckouts).where({ workspaceId, publishStarted: true }).first('estimateId');
}

export async function updateSquareSettings(identity: WorkspaceIdentity, input: unknown) {
  const config = requireConfig();
  const action = squareSettingsCommand.parse(input);
  const { workspaceId } = identity;
  if (action.type === 'disconnect') {
    await authorizedSettings(identity, false, async trx => {
      if (await outstandingCheckout(trx, workspaceId)) throw new AuthorizationAccessError();
      await trx(table).where({ workspaceId }).delete();
    });
    return;
  }
  const { credential, revision } = await access(identity, config);
  const locationId = action.values.destinationId;
  const locationName = await readSquareLocation(config, credential, locationId);
  await authorizedSettings(identity, true, async trx => {
    const row = await squareConnection(trx, workspaceId);
    if (row?.revision !== revision) throw new AuthorizationAccessError();
    if (action.type === 'save' && (row.locationId !== locationId || row.locationName !== locationName)) {
      await trx(table).where({ workspaceId, revision }).update({ locationId, locationName, revision: randomUUID() });
    }
  });
}
