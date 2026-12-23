import type { Knex } from 'knex';
import type { AIReadAuthority, PermissionId } from '@salesmora/contracts';
import { authorize } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceRead } from '../authorization/store';
import { workspaceEntitlements } from '../billing/entitlements';
import { slackConfig } from './slack';
import { slackConnections, type SlackConnection } from './slack-deliveries';

export function slackSetupStatus(connection: Pick<SlackConnection, 'enabled' | 'reconnect'> | undefined) {
  if (!connection) return 'disconnected';
  return connection.reconnect ? 'reconnect' : connection.enabled ? 'enabled' : 'disabled';
}

export async function readAISlackIntegrationStatus(
  db: Knex,
  authority: AIReadAuthority,
  enabled: readonly PermissionId[],
  configured = !!slackConfig(process.env),
) {
  if (authority.grants['integrations.read'] !== 'enabled') throw new AuthorizationAccessError();
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    if (!authorize(context, { permission: 'integrations.read' }).allowed) throw new AuthorizationAccessError();
    if (!configured) return 'unavailable';
    const connection = await trx<SlackConnection>(slackConnections).where({ workspaceId: context.workspaceId })
      .first('enabled', 'reconnect');
    const { plan } = await workspaceEntitlements(trx, context.workspaceId);
    if (plan.id === 'free') return connection ? 'paused-by-plan' : 'paid-plan-required';
    return slackSetupStatus(connection);
  });
}
