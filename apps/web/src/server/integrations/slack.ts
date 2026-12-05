import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { AuthorizationAccessError, withCurrentWorkspaceMutation, workspaceEntitlements, type Knex, type WorkspaceIdentity } from '@salesmora/data';
import { exchangeSlackCode, newSlackAttempt, openSlackWebhook, postSlackMessage, sealSlackWebhook, slackConfig, slackConsentUrl, type SlackAttempt, type SlackConfig } from '@salesmora/data/integrations/slack';
import { slackAlertTitles, slackConnections, slackDeliveries, type SlackConnection } from '@salesmora/data/integrations/slack-deliveries';
import { defaultSlackAlerts, slackAlertKinds, slackSettingsCommand, type SlackAlertKind } from '@salesmora/contracts';
import { authorize } from '@salesmora/domain';
import type { IntegrationsPageEntry } from '../../features/integrations/integrations-page/integrations-page';
import { enabledPermissions } from '../authorization/permissions';
import { database } from '../workspaces/store';

export const slackCookie = '__Host-salesmora-slack';
export const slackCookieOptions = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/', maxAge: 600 };

export async function readSlackSetupState(trx: Knex.Transaction, workspaceId: string, paid: boolean): Promise<IntegrationsPageEntry> {
  const row = await trx<SlackConnection>(slackConnections).where({ workspaceId })
    .first('revision', 'enabled', 'reconnect', 'teamName', 'channelId', 'channelName', 'alertKinds');
  if (!row) return { id: 'slack', status: 'disconnected' };
  const scope = { workspaceId, connectionRevision: row.revision };
  const [last, failures, issueCount] = paid ? await Promise.all([
    trx(slackDeliveries).where({ ...scope, status: 'sent' }).orderBy('sentAt', 'desc').first('sentAt'),
    trx(slackDeliveries).where(scope).whereIn('status', ['failed', 'uncertain']).orderBy('availableAt', 'desc').limit(10).select('id', 'kind', 'reference', 'failure'),
    trx(slackDeliveries).where(scope).whereIn('status', ['failed', 'uncertain']).count({ count: 'id' }).first(),
  ]) : [undefined, [], undefined];
  return {
    id: 'slack', status: row.reconnect ? 'reconnect' : row.enabled ? 'enabled' : 'disabled', hasConfiguration: true,
    account: { label: row.teamName }, destinations: [{ id: row.channelId, label: row.channelName }],
    values: { destinationId: row.channelId, slackAlerts: row.alertKinds },
    lastSuccessfulDelivery: last?.sentAt ? new Date(last.sentAt).toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : undefined,
    deliveryIssueCount: Number(issueCount?.count ?? 0), issues: failures.map(failure => ({
      id: failure.id, label: `${slackAlertTitles[failure.kind as SlackAlertKind]} · ${failure.reference}`,
      message: failure.failure === 'uncertain' ? 'Slack may have posted this alert. Check the channel before retrying.'
        : failure.failure === 'reconnect' ? 'Slack no longer accepts messages for this channel. Reconnect Slack.'
          : failure.failure === 'rate-limited' ? 'Slack kept rate-limiting this alert. Try again when the channel is quieter.' : 'Slack rejected this alert.',
      canRetry: ['uncertain', 'rate-limited'].includes(failure.failure),
    })),
  };
}

async function authorizedSettings<T>(identity: WorkspaceIdentity, paid: boolean, run: (trx: Knex.Transaction) => Promise<T>) {
  return withCurrentWorkspaceMutation(database(), identity, enabledPermissions, async (trx, context) => {
    if (!authorize(context, { permission: 'integrations.manage' }).allowed || (paid && (await workspaceEntitlements(trx, identity.workspaceId)).plan.id === 'free')) throw new AuthorizationAccessError();
    return run(trx);
  });
}
function requireConfig() {
  const config = slackConfig(process.env);
  if (!config) throw new AuthorizationAccessError();
  return config;
}
export async function beginSlackConnection(identity: WorkspaceIdentity, sessionId: string) {
  const config = requireConfig();
  const revision = await authorizedSettings(identity, true, async trx =>
    (await trx<SlackConnection>(slackConnections).where({ workspaceId: identity.workspaceId }).first('revision'))?.revision ?? null);
  const { attempt, cookie } = newSlackAttempt(config, identity.workspaceId, sessionId, revision);
  (await cookies()).set(slackCookie, cookie, slackCookieOptions);
  return slackConsentUrl(config, attempt);
}
export async function completeSlackConnection(userId: string, attempt: SlackAttempt, code: string, config: SlackConfig) {
  const { workspaceId } = attempt;
  await authorizedSettings({ userId, workspaceId }, true, async trx => {
    const current = await trx<SlackConnection>(slackConnections).where({ workspaceId }).first('revision', 'alertKinds');
    if ((current?.revision ?? null) !== attempt.revision) throw new AuthorizationAccessError();
    const { webhook, ...destination } = await exchangeSlackCode(config, code);
    const row = { ...destination, credential: sealSlackWebhook(config, workspaceId, webhook), revision: randomUUID(), enabled: false,
      reconnect: false, lastTestAt: null, retryAfter: null, alertKinds: JSON.stringify(current?.alertKinds ?? defaultSlackAlerts) };
    await trx(slackConnections).insert({ workspaceId, ...row }).onConflict('workspaceId').merge(row);
  });
}

export async function updateSlackSettings(identity: WorkspaceIdentity, input: unknown) {
  const config = requireConfig(), command = slackSettingsCommand.parse(input), { workspaceId } = identity;
  return authorizedSettings(identity, command.type !== 'disable' && command.type !== 'disconnect', async trx => {
    const target = trx<SlackConnection>(slackConnections).where({ workspaceId });
    const connection = await target.clone().first();
    if (!connection) throw new AuthorizationAccessError();
    if (command.type === 'disconnect') { await target.delete(); return true; }
    if (command.type === 'disable') { await target.update({ enabled: false, revision: randomUUID() }); return true; }
    if (connection.reconnect) throw new AuthorizationAccessError();
    if (command.type === 'retry') {
      if (!connection.enabled) throw new AuthorizationAccessError();
      const updated = await trx(slackDeliveries).where({ workspaceId, id: command.deliveryId, connectionRevision: connection.revision })
        .whereIn('status', ['failed', 'uncertain']).whereIn('failure', ['uncertain', 'rate-limited'])
        .whereIn('kind', connection.alertKinds)
        .update({ status: 'queued', attempts: 0, availableAt: trx.fn.now(), startedAt: null, failure: null });
      if (updated !== 1) throw new AuthorizationAccessError();
      return true;
    }
    if (!('values' in command) || command.values.destinationId !== connection.channelId) throw new AuthorizationAccessError();
    if (command.type === 'enable' || command.type === 'save') {
      if (command.type === 'save' && !connection.enabled) throw new AuthorizationAccessError();
      const alertKinds = slackAlertKinds.filter(kind => (command.values.slackAlerts ?? connection.alertKinds).includes(kind));
      await target.update({ enabled: true, alertKinds: trx.raw('?::jsonb', [JSON.stringify(alertKinds)]) });
      const disabled = connection.alertKinds.filter(kind => !alertKinds.includes(kind));
      if (disabled.length) await trx(slackDeliveries).where({ workspaceId, connectionRevision: connection.revision })
        .whereIn('kind', disabled).whereIn('status', ['queued', 'sending', 'failed', 'uncertain']).update({ status: 'cancelled' });
      return true;
    }
    if (connection.lastTestAt && Date.now() - new Date(connection.lastTestAt).getTime() < 30_000) return false;
    if (connection.retryAfter && new Date(connection.retryAfter).getTime() > Date.now()) return false;
    await target.update({ lastTestAt: new Date() });
    const result = await postSlackMessage(openSlackWebhook(config, workspaceId, connection.credential), 'SalesMora test message · This is a sample alert.');
    if (result.status === 'reconnect') await target.update({ reconnect: true });
    if (result.status === 'rate-limited' && result.delaySeconds <= 86_400 * 30) await target.update({ retryAfter: new Date(Date.now() + result.delaySeconds * 1000) });
    return result.status === 'sent';
  });
}
