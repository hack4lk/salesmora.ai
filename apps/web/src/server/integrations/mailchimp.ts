import 'server-only';
import { randomUUID } from 'node:crypto';
import { mailchimpSettingsCommand, type CustomerMarketingTrigger } from '@salesmora/contracts';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, workspaceEntitlements, type Knex, type WorkspaceIdentity } from '@salesmora/data';
import { exchangeMailchimpCode, listMailchimpAudiences, mailchimpApiKeyCredential, mailchimpConfig, MailchimpProviderError,
  newMailchimpAttempt, openMailchimpCredential, readMailchimpAccount, readMailchimpAudience, sealMailchimpCredential,
  type MailchimpAttempt, type MailchimpConfig, type MailchimpCredential } from '@salesmora/data/integrations/mailchimp';
import { authorize } from '@salesmora/domain';
import { cookies } from 'next/headers';
import type { IntegrationSetupState } from '../../features/integrations/integration-setup-drawer/integration-setup-drawer';
import { enabledPermissions } from '../authorization/permissions';
import { database } from '../workspaces/store';

const table = 'workspaceMailchimpConnections';
type Connection = {
  workspaceId: string; revision: string; credential: string; accountId: string; accountName: string; enabled: boolean;
  audienceId: string | null; audienceName: string | null; trigger: CustomerMarketingTrigger | null;
};
export function mailchimpConnection(trx: Knex.Transaction, workspaceId: string) {
  return trx<Connection>(table).where({ workspaceId }).first();
}

export const mailchimpCookie = (config: MailchimpConfig) =>
  config.origin.startsWith('https:') ? '__Host-salesmora-mailchimp' : 'salesmora-mailchimp';
export const mailchimpCookieOptions = (config: MailchimpConfig) => ({
  httpOnly: true, secure: config.origin.startsWith('https:'), sameSite: 'lax' as const, path: '/', maxAge: 600,
});

function requireConfig() {
  const config = mailchimpConfig(process.env);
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

export async function mailchimpSetupState(config: MailchimpConfig, row: Connection | undefined, canManage: boolean, paid: boolean): Promise<IntegrationSetupState> {
  if (!row) return { status: 'disconnected' };
  const canList = canManage && paid;
  let destinations = row.audienceId && row.audienceName ? [{ id: canList ? row.audienceId : 'saved', label: row.audienceName }] : [];
  let status: IntegrationSetupState['status'] = row.enabled ? 'enabled' : row.audienceId ? 'disabled' : 'incomplete';
  let setupError = false;
  if (canList) {
    let credential: MailchimpCredential | undefined;
    try { credential = openMailchimpCredential(config, row.workspaceId, row.credential); }
    catch { status = 'reconnect'; }
    if (credential) try {
      destinations = await listMailchimpAudiences(credential);
      if (row.audienceId && !destinations.some(audience => audience.id === row.audienceId)) status = 'incomplete';
    } catch (error) {
      destinations = [];
      if (error instanceof MailchimpProviderError && [401, 403].includes(error.status)) status = 'reconnect';
      else setupError = true;
    }
  }
  return {
    status, account: { label: row.accountName }, destinations, setupError,
    hasConfiguration: row.enabled || !!row.audienceId,
    values: { destinationId: canList ? row.audienceId ?? undefined : destinations[0]?.id, trigger: row.trigger ?? undefined },
  };
}

export async function beginMailchimpConnection(identity: WorkspaceIdentity, sessionId: string) {
  const config = requireConfig();
  const revision = await authorizedSettings(identity, true, async trx =>
    (await mailchimpConnection(trx, identity.workspaceId))?.revision ?? null);
  const attempt = newMailchimpAttempt(config, identity.workspaceId, sessionId, revision);
  (await cookies()).set(mailchimpCookie(config), attempt.envelope, mailchimpCookieOptions(config));
  return attempt.url;
}

async function saveConnection(trx: Knex.Transaction, config: MailchimpConfig, workspaceId: string,
  current: Connection | undefined, credential: MailchimpCredential) {
  const account = await readMailchimpAccount(credential);
  const sameAccount = current?.accountId === account.id;
  await trx(table).insert({
    workspaceId, revision: randomUUID(), credential: sealMailchimpCredential(config, workspaceId, credential),
    accountId: account.id, accountName: account.name, enabled: false,
    audienceId: sameAccount ? current.audienceId : null, audienceName: sameAccount ? current.audienceName : null,
    trigger: sameAccount ? current.trigger : null,
  }).onConflict('workspaceId').merge();
}

export async function completeMailchimpConnection(userId: string, attempt: MailchimpAttempt, code: string, config: MailchimpConfig) {
  return authorizedSettings({ userId, workspaceId: attempt.workspaceId }, true, async trx => {
    const current = await mailchimpConnection(trx, attempt.workspaceId);
    if ((current?.revision ?? null) !== attempt.revision) throw new AuthorizationAccessError();
    await saveConnection(trx, config, attempt.workspaceId, current, await exchangeMailchimpCode(config, code));
  });
}

export async function connectMailchimpApiKey(identity: WorkspaceIdentity, apiKey: string) {
  const config = requireConfig();
  return authorizedSettings(identity, true, async trx => {
    const current = await mailchimpConnection(trx, identity.workspaceId);
    await saveConnection(trx, config, identity.workspaceId, current, mailchimpApiKeyCredential(apiKey));
  });
}

export async function updateMailchimpSettings(identity: WorkspaceIdentity, input: unknown) {
  const config = requireConfig(), action = mailchimpSettingsCommand.parse(input);
  return authorizedSettings(identity, 'values' in action, async trx => {
    const row = await mailchimpConnection(trx, identity.workspaceId);
    if (!row) throw new AuthorizationAccessError();
    const target = trx(table).where({ workspaceId: identity.workspaceId });
    if (!('values' in action)) {
      if (action.type === 'disconnect') await target.delete();
      else await target.update({ enabled: false, revision: randomUUID() });
      return;
    }
    if (action.type === 'save' && !row.enabled) throw new AuthorizationAccessError();
    const audienceId = action.values.destinationId;
    const audienceName = await readMailchimpAudience(openMailchimpCredential(config, identity.workspaceId, row.credential), audienceId);
    if (action.type !== 'test') await target.update({
      enabled: true, audienceId, audienceName, trigger: action.values.trigger, revision: randomUUID(),
    });
  });
}
