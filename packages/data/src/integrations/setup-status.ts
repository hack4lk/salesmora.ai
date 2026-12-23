import type { Knex } from 'knex';
import { aiIntegrationSetupInputSchema, aiSavedProviderInput, type AIReadAuthority, type PermissionId } from '@salesmora/contracts';
import { authorize } from '@salesmora/domain';
import { AuthorizationAccessError, withCurrentWorkspaceRead } from '../authorization/store';
import { workspaceEntitlements } from '../billing/entitlements';
import { readQuickBooksSetupInTransaction } from '../invoices/quickbooks';
import { googleCalendarConfig } from './google-calendar';
import { mailchimpConfig } from './mailchimp';
import { mailchimpEnrollmentConfig } from './mailchimp-enrollments';
import { constantContactConfig } from './constant-contact';
import { constantContactConnections } from './constant-contact-connection';
import { constantContactEnrollmentConfig } from './constant-contact-enrollments';
import { squareConfig, squareCheckoutAllowedForWorkspace } from './square';
import { squareConnections } from './square-checkout-store';

export const googleCalendarConnectionsTable = 'workspaceGoogleCalendars';

export function googleCalendarSavedStatus(connection: { enabled: boolean; hasDestination: boolean } | undefined) {
  if (!connection) return 'disconnected';
  return connection.enabled ? 'enabled' : connection.hasDestination ? 'disabled' : 'incomplete';
}

async function readGoogleCalendarSavedSetup(trx: Knex.Transaction, workspaceId: string) {
  if (!googleCalendarConfig(process.env)) return { status: 'coming-soon' as const, hasConfiguration: false };
  const saved = await trx(googleCalendarConnectionsTable).where({ workspaceId })
    .first<{ enabled: boolean; hasDestination: boolean } | undefined>('enabled',
      trx.raw(`coalesce("calendarId" <> '', false) AS "hasDestination"`));
  return { status: googleCalendarSavedStatus(saved), hasConfiguration: Boolean(saved?.enabled || saved?.hasDestination) };
}

export async function readAIIntegrationSetupStatus(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  if (authority.grants['integrations.read'] !== 'enabled' || authority.grants['integrations.setup.detail'] !== 'enabled')
    throw new AuthorizationAccessError();
  const { provider } = aiIntegrationSetupInputSchema.parse(raw);
  const identity = { workspaceId: authority.workspace, userId: authority.sub };
  return withCurrentWorkspaceRead(db, identity, enabled, async (trx, context) => {
    if (!authorize(context, { permission: 'integrations.read' }).allowed) throw new AuthorizationAccessError();
    const { plan } = await workspaceEntitlements(trx, context.workspaceId);
    const setup = provider === 'google-calendar'
      ? await readGoogleCalendarSavedSetup(trx, context.workspaceId)
      : await readQuickBooksSetupInTransaction(trx, context.workspaceId, plan.id);
    const status = plan.id === 'free' && setup.status !== 'coming-soon'
      ? setup.hasConfiguration ? 'paused-by-plan' : 'paid-plan-required'
      : setup.status;
    return { provider, status };
  });
}

export async function readAISavedProviderStatus(db: Knex, authority: AIReadAuthority, enabled: readonly PermissionId[], raw: unknown) {
  if (authority.grants['integrations.read'] !== 'enabled' || authority.grants['integrations.providers.detail'] !== 'enabled')
    throw new AuthorizationAccessError();
  const { provider } = aiSavedProviderInput.parse(raw);
  return withCurrentWorkspaceRead(db, { workspaceId: authority.workspace, userId: authority.sub }, enabled, async (trx, context) => {
    if (!authorize(context, { permission: 'integrations.read' }).allowed) throw new AuthorizationAccessError();
    const env = process.env;
    const release = { square: squareConfig, mailchimp: mailchimpConfig, 'constant-contact': constantContactConfig };
    if (!release[provider](env)) return { provider, status: 'unavailable' };
    const workspaceId = context.workspaceId;
    const { plan } = await workspaceEntitlements(trx, workspaceId);
    if (provider === 'square') {
      const saved = await trx(squareConnections).where({ workspaceId })
        .first<{ configured: boolean; checkoutAuthorized: boolean } | undefined>(
          trx.raw(`coalesce("locationId" <> '', false) AS configured`), 'checkoutAuthorized');
      const checkout = squareCheckoutAllowedForWorkspace(env, workspaceId);
      const status = plan.id === 'free' ? saved?.configured ? 'paused-by-plan' : 'paid-plan-required'
        : !saved ? 'disconnected' : checkout && !saved.checkoutAuthorized ? 'reconnect'
          : !saved.configured ? 'incomplete' : checkout ? 'enabled' : 'setup-saved';
      return { provider, status };
    }
    const table = provider === 'mailchimp' ? 'workspaceMailchimpConnections' : constantContactConnections;
    const destination = provider === 'mailchimp' ? 'audienceId' : 'listId';
    const enrollment = provider === 'mailchimp' ? mailchimpEnrollmentConfig : constantContactEnrollmentConfig;
    const saved = await trx(table).where({ workspaceId }).first<{ configured: boolean; enabled: boolean } | undefined>(
      trx.raw(`nullif(??::text, '') IS NOT NULL AS configured`, [destination]), 'enabled');
    const status = plan.id === 'free' ? saved?.configured ? 'paused-by-plan' : 'paid-plan-required'
      : !saved ? 'disconnected' : !saved.configured ? 'incomplete'
        : !enrollment(env) ? 'setup-saved' : saved.enabled ? 'enabled' : 'disabled';
    return { provider, status };
  });
}
