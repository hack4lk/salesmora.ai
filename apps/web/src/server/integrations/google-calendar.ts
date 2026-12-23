import 'server-only';
import { randomUUID } from 'node:crypto';
import { googleCalendarSettingsCommand } from '@salesmora/contracts';
import { cookies } from 'next/headers';
import { AuthorizationAccessError, googleCalendarConnectionsTable as table, googleCalendarSavedStatus, readCalendarVisit, withCurrentWorkspaceMutation, withWorkspaceAuthorization, workspaceEntitlements, type Knex, type WorkspaceIdentity } from '@salesmora/data';
import { addGoogleCalendarVisit, exchangeGoogleCalendarCode, googleCalendarAccessToken, googleCalendarConfig, googleCalendarConsentUrl,
  googleCalendarVisitEvent, GoogleCalendarProviderError, listGoogleCalendarDestinations, newGoogleCalendarAttempt, sealGoogleCalendarCredential,
  verifyGoogleCalendarDestination, type GoogleCalendarAttempt, type GoogleCalendarConfig } from '@salesmora/data/integrations/google-calendar';
import { authorize } from '@salesmora/domain';
import { enqueueSlackGoogleCalendarIssue } from '@salesmora/data/integrations/slack-deliveries';
import type { IntegrationSetupState } from '../../features/integrations/integration-setup-drawer/integration-setup-drawer';
import { enabledPermissions } from '../authorization/permissions';
import { database } from '../workspaces/store';

type Connection = { revision: string; credential: string; enabled: boolean; calendarId: string | null; calendarName: string | null };
export const googleCalendarCookie = (config: GoogleCalendarConfig) => config.origin.startsWith('https:') ? '__Host-salesmora-google-calendar' : 'salesmora-google-calendar';
export const googleCalendarCookieOptions = (config: GoogleCalendarConfig) => ({
  httpOnly: true, secure: config.origin.startsWith('https:'), sameSite: 'lax' as const, path: '/', maxAge: 600,
});
export function googleCalendarConnection(trx: Knex.Transaction, workspaceId: string) {
  return trx<Connection & { workspaceId: string }>(table).where({ workspaceId }).first('revision', 'credential', 'enabled', 'calendarId', 'calendarName');
}

export async function googleCalendarSetupState(config: GoogleCalendarConfig, workspaceId: string, connection: Connection | undefined, canManage: boolean, paid: boolean): Promise<IntegrationSetupState> {
  if (!connection) return { status: 'disconnected' };
  let destinations = connection.calendarId && connection.calendarName ? [{ id: 'saved', label: connection.calendarName }] : [];
  let status: IntegrationSetupState['status'] = googleCalendarSavedStatus({ enabled: connection.enabled, hasDestination: Boolean(connection.calendarId) });
  let setupError = false;
  if (canManage && paid) {
    try {
      destinations = await listGoogleCalendarDestinations(await googleCalendarAccessToken(config, workspaceId, connection.credential));
    } catch (error) {
      destinations = [];
      if (error instanceof GoogleCalendarProviderError && [401, 403].includes(error.status ?? 0)) status = 'reconnect';
      else setupError = true;
    }
  }
  return {
    status, account: { label: 'Google Calendar' }, hasConfiguration: connection.enabled || !!connection.calendarId,
    destinations, values: { destinationId: canManage && paid ? connection.calendarId ?? undefined : destinations[0]?.id }, setupError,
  };
}

async function authorizedSettings<T>(identity: WorkspaceIdentity, paid: boolean, run: (trx: Knex.Transaction) => Promise<T>) {
  return withCurrentWorkspaceMutation(database(), identity, enabledPermissions, async (trx, context) => {
    if (!authorize(context, { permission: 'integrations.manage' }).allowed || (paid && (await workspaceEntitlements(trx, identity.workspaceId)).plan.id === 'free')) {
      throw new AuthorizationAccessError();
    }
    return run(trx);
  });
}
function requireConfig() {
  const config = googleCalendarConfig(process.env);
  if (!config) throw new AuthorizationAccessError();
  return config;
}
export async function beginGoogleCalendarConnection(identity: WorkspaceIdentity, sessionId: string) {
  const config = requireConfig();
  const revision = await authorizedSettings(identity, true, async trx => (await googleCalendarConnection(trx, identity.workspaceId))?.revision ?? null);
  const { attempt, envelope } = newGoogleCalendarAttempt(config, identity.workspaceId, sessionId, revision);
  (await cookies()).set(googleCalendarCookie(config), envelope, googleCalendarCookieOptions(config));
  return googleCalendarConsentUrl(config, attempt);
}
export async function completeGoogleCalendarConnection(userId: string, attempt: GoogleCalendarAttempt, code: string, config: GoogleCalendarConfig) {
  const identity = { userId, workspaceId: attempt.workspaceId };
  return authorizedSettings(identity, true, async trx => {
    const current = await googleCalendarConnection(trx, identity.workspaceId);
    if ((current?.revision ?? null) !== attempt.revision) throw new AuthorizationAccessError();
    const refreshToken = await exchangeGoogleCalendarCode(config, attempt, code);
    const row = { revision: randomUUID(), credential: sealGoogleCalendarCredential(config, identity.workspaceId, refreshToken), enabled: false, calendarId: null, calendarName: null };
    await trx(table).insert({ workspaceId: identity.workspaceId, ...row }).onConflict('workspaceId').merge(row);
  });
}
export async function updateGoogleCalendarSettings(identity: WorkspaceIdentity, command: unknown) {
  const config = requireConfig(), action = googleCalendarSettingsCommand.parse(command);
  return authorizedSettings(identity, 'values' in action, async trx => {
    const row = await googleCalendarConnection(trx, identity.workspaceId);
    if (!row) throw new AuthorizationAccessError();
    const selected = trx(table).where({ workspaceId: identity.workspaceId });
    if (!('values' in action)) {
      if (action.type === 'disconnect') await selected.delete();
      else await selected.update({ enabled: false, revision: randomUUID() });
      return;
    }
    if (action.type === 'save' && !row.enabled) throw new AuthorizationAccessError();
    const token = await googleCalendarAccessToken(config, identity.workspaceId, row.credential);
    const calendarId = action.values.destinationId;
    const calendarName = await verifyGoogleCalendarDestination(token, calendarId);
    if (action.type !== 'test') await selected.update({ enabled: true, calendarId, calendarName, revision: randomUUID() });
  });
}

export async function googleCalendarVisitConnection(identity: WorkspaceIdentity) {
  if (!googleCalendarConfig(process.env)) return undefined;
  // This read powers presentation only. The event request rechecks current authority and destination.
  return withWorkspaceAuthorization(database(), identity, enabledPermissions, false, async trx => {
    if ((await workspaceEntitlements(trx, identity.workspaceId)).plan.id === 'free') return undefined;
    const connection = await googleCalendarConnection(trx, identity.workspaceId);
    return connection?.enabled && connection.calendarId ? connection.revision : undefined;
  });
}
export async function exportVisitToGoogleCalendar(identity: WorkspaceIdentity, visitId: string, revision: string, connectionRevision: string) {
  const config = requireConfig();
  const result = await withCurrentWorkspaceMutation(database(), identity, enabledPermissions, async trx => {
    const visit = await readCalendarVisit(trx, identity, enabledPermissions, visitId);
    if (!visit.scheduledDate || !visit.canReschedule || (await workspaceEntitlements(trx, identity.workspaceId)).plan.id === 'free') throw new AuthorizationAccessError();
    if (visit.revision !== revision) return null;
    const connection = await googleCalendarConnection(trx, identity.workspaceId);
    if (!connection?.enabled || !connection.calendarId) throw new AuthorizationAccessError();
    if (connection.revision !== connectionRevision) return null;
    const event = googleCalendarVisitEvent(config.origin, identity.workspaceId, connection.calendarId, visit);
    try {
      const token = await googleCalendarAccessToken(config, identity.workspaceId, connection.credential);
      return { url: await addGoogleCalendarVisit(token, connection.calendarId, event) };
    } catch (error) {
      await enqueueSlackGoogleCalendarIssue(trx, identity.workspaceId, `${visitId}:${revision}:${connectionRevision}`, visit.records.map(record => record.number));
      return { error };
    }
  });
  if (result && 'error' in result) throw result.error;
  return result?.url ?? null;
}
