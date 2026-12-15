import { authorize } from '@salesmora/domain';
import { revalidatePath } from 'next/cache';
import { AuthorizationAccessError, workspaceBillingEnabled, workspaceEntitlements, changeQuickBooksSettings, quickBooksReleased, quickBooksSettings } from '@salesmora/data';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { integrationDefinitions, type IntegrationId } from '../../../features/integrations/integration-catalog/integration-catalog.data';
import { IntegrationsPage, type IntegrationsPageEntry, type IntegrationsPageProps } from '../../../features/integrations/integrations-page/integrations-page';
import { integrationsPageData as copy } from '../../../features/integrations/integrations-page/integrations-page.data';
import { WorkspaceShell } from '../../../features/workspace/workspace-shell/workspace-shell';
import { auth } from '../../../server/auth/auth';
import { getSession } from '../../../server/auth/session';
import { authorizedWorkspace, enabledPermissions, workspaceCapabilities, workspaceNavigationPages } from '../../../server/authorization/permissions';
import { database, findWorkspace } from '../../../server/workspaces/store';
import { googleCalendarConfig } from '@salesmora/data/integrations/google-calendar';
import { beginGoogleCalendarConnection, googleCalendarConnection, googleCalendarSetupState, updateGoogleCalendarSettings } from '../../../server/integrations/google-calendar';
import { slackConfig } from '@salesmora/data/integrations/slack';
import { beginSlackConnection, readSlackSetupState, updateSlackSettings } from '../../../server/integrations/slack';
import { mailchimpConfig } from '@salesmora/data/integrations/mailchimp';
import { beginMailchimpConnection, mailchimpConnection, mailchimpSetupState, updateMailchimpSettings } from '../../../server/integrations/mailchimp';
import { constantContactConfig } from '@salesmora/data/integrations/constant-contact';
import { beginConstantContactConnection, constantContactConnection, constantContactSetupState, updateConstantContactSettings } from '../../../server/integrations/constant-contact';

import { squareConfig } from '@salesmora/data/integrations/square';
import { beginSquareConnection, squareConnection, squareSetupState, updateSquareSettings } from '../../../server/integrations/square';

export const metadata = { title: copy.title };

const plannedIntegrations: readonly IntegrationsPageEntry[] = (Object.keys(integrationDefinitions) as IntegrationId[])
  .map(id => ({ id, status: 'coming-soon' }));
const workspaceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function signOut() {
  'use server';
  await auth.api.signOut({ headers: await headers() });
  redirect('/login');
}

export default async function WorkspaceIntegrationsPage({ searchParams }: {
  searchParams: Promise<{ workspace?: string | string[]; integration?: string; google?: string; slack?: string; mailchimp?: string; constantContact?: string; square?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect('/login');

  const { workspace: requested, integration, google, slack, mailchimp, constantContact, square } = await searchParams;
  if (requested !== undefined && (typeof requested !== 'string' || !workspaceIdPattern.test(requested))) notFound();
  const workspace = await findWorkspace(session.user.id, requested);
  if (!workspace) {
    if (requested) notFound();
    redirect('/setup');
  }

  const googleConfig = googleCalendarConfig(process.env);
  const slackAvailable = !!slackConfig(process.env);
  const mailchimpAvailable = mailchimpConfig(process.env);
  const squareAvailable = squareConfig(process.env);
  const constantContactAvailable = constantContactConfig(process.env);
  const { context, capabilities, paid, quickBooksAvailable, quickBooksEnabled, googleConnection, slackState, mailchimpRow, constantContactRow, squareRow } = await authorizedWorkspace(session.user.id, workspace.id, false, async (trx, context) => {
    const capabilities = workspaceCapabilities(context);
    if (!capabilities.readIntegrations) throw new AuthorizationAccessError();
    const { plan } = await workspaceEntitlements(trx, context.workspaceId);
    const quickBooksAvailable = await quickBooksReleased(trx, context.workspaceId, plan.id);
    const quickBooksEnabled = process.env.QUICKBOOKS_EXPORT_ENABLED === 'true' &&
      (await quickBooksSettings(trx, context.workspaceId))?.enabled === true;
    const googleConnection = googleConfig ? await googleCalendarConnection(trx, workspace.id) : undefined;
    const paid = plan.id !== 'free';
    const slackState = slackAvailable ? await readSlackSetupState(trx, workspace.id, paid) : undefined;
    const mailchimpRow = mailchimpAvailable ? await mailchimpConnection(trx, workspace.id) : undefined;
    const constantContactRow = constantContactAvailable ? await constantContactConnection(trx, workspace.id) : undefined;
    const squareRow = squareAvailable ? await squareConnection(trx, workspace.id) : undefined;
    return { context, capabilities, paid, quickBooksAvailable, quickBooksEnabled, googleConnection, slackState, mailchimpRow, constantContactRow, squareRow };
  }).catch(error => {
    if (error instanceof AuthorizationAccessError) notFound();
    throw error;
  });
  const billingAvailable = capabilities.billing && workspaceBillingEnabled();
  const canManage = authorize(context, { permission: 'integrations.manage' }).allowed;
  const googleState = googleConfig ? await googleCalendarSetupState(googleConfig, workspace.id, googleConnection, canManage, paid) : undefined;
  const mailchimpState = mailchimpAvailable ? await mailchimpSetupState(mailchimpAvailable, mailchimpRow, canManage, paid) : undefined;
  const constantContactState = constantContactAvailable ? await constantContactSetupState(constantContactAvailable,
    { userId: session.user.id, workspaceId: workspace.id }, constantContactRow, canManage, paid) : undefined;
  const squareState = squareAvailable ? await squareSetupState(squareAvailable,
    { userId: session.user.id, workspaceId: workspace.id }, squareRow, canManage, paid) : undefined;
  const integrations: IntegrationsPageEntry[] = plannedIntegrations.map(entry => {
    if (entry.id === 'square') return squareState ? { id: entry.id, ...squareState } : { id: entry.id, status: 'unavailable' };
    if (entry.id === 'google-calendar' && googleState) return { id: entry.id, ...googleState };
    if (entry.id === 'slack') return slackState ?? { id: entry.id, status: 'unavailable' };
    if (entry.id === 'mailchimp' && mailchimpState) return { id: entry.id, ...mailchimpState };
    if (entry.id === 'constant-contact' && constantContactState) return { id: entry.id, ...constantContactState };
    if (entry.id !== 'quickbooks' || (!quickBooksAvailable && (paid || !quickBooksEnabled))) return entry;
    return { id: 'quickbooks', status: quickBooksEnabled ? 'enabled' : 'disabled',
      hasConfiguration: quickBooksEnabled, values: { invoiceImportConfirmed: quickBooksEnabled } };
  });
  const workspaceId = workspace.id;
  const onAction: NonNullable<IntegrationsPageProps['onAction']> = async (id, action) => {
    'use server';
    const currentSession = await getSession();
    if (!currentSession) throw new AuthorizationAccessError();
    const identity = { userId: currentSession.user.id, workspaceId };
    if (id === 'google-calendar') {
      if (action.type === 'connect' || action.type === 'reconnect') redirect(await beginGoogleCalendarConnection(identity, currentSession.session.id));
      await updateGoogleCalendarSettings(identity, action);
      revalidatePath('/calendar');
    } else if (id === 'mailchimp') {
      if (action.type === 'connect' || action.type === 'reconnect') redirect(await beginMailchimpConnection(identity, currentSession.session.id));
      try { await updateMailchimpSettings(identity, action); }
      catch { return 'failed'; }
    } else if (id === 'constant-contact') {
      if (action.type === 'connect' || action.type === 'reconnect') redirect(await beginConstantContactConnection(identity, currentSession.session.id));
      try { await updateConstantContactSettings(identity, action); }
      catch { return 'failed'; }
    } else if (id === 'square') {
      if (action.type === 'connect' || action.type === 'reconnect') {
        return { authorizationUrl: await beginSquareConnection(identity, currentSession.session.id) };
      }
      try { await updateSquareSettings(identity, action); }
      catch { return 'failed'; }
    } else if (id === 'quickbooks') {
      await changeQuickBooksSettings(database(), identity, enabledPermissions, action);
    } else if (id === 'slack') {
      if (action.type === 'connect' || action.type === 'reconnect') redirect(await beginSlackConnection(identity, currentSession.session.id));
      const successful = await updateSlackSettings(identity, action);
      if (!successful) {
        revalidatePath('/integrations');
        return 'failed';
      }
    } else throw new AuthorizationAccessError();
    revalidatePath('/integrations');
    return 'complete';
  };


  const initialIntegration = integration === 'google-calendar' && googleConfig ? 'google-calendar'
    : integration === 'mailchimp' && mailchimpAvailable ? 'mailchimp'
    : integration === 'constant-contact' && constantContactAvailable ? 'constant-contact'
    : integration === 'square' ? 'square'
    : integration === 'slack' ? 'slack' : undefined;
  const result = initialIntegration === 'square' ? square
    : initialIntegration === 'constant-contact' ? constantContact
    : initialIntegration === 'slack' ? slack : initialIntegration === 'mailchimp' ? mailchimp : google;
  return (
    <WorkspaceShell currentPage="integrations" contentWidth="full"
      workspaceId={workspace.id} workspaceName={workspace.businessName}
      user={{ name: session.user.name, email: session.user.email, role: context.membership.role }}
      authorizedPages={await workspaceNavigationPages(context)} billingAvailable={billingAvailable}
      ganttAvailable={capabilities.readGantt} jobNotificationsAvailable={capabilities.jobNotifications}
      permissionsAvailable={capabilities.permissions} onSignOut={signOut}>
      <IntegrationsPage key={workspace.id} integrations={integrations} paid={paid} canManage={canManage} onAction={onAction}
        mailchimpWorkspaceId={mailchimpAvailable ? workspaceId : undefined}
        initialIntegration={initialIntegration}
        connectionResult={result === 'failed' || result === 'cancelled' ? result : undefined}
        billingHref={billingAvailable ? `/settings/billing?workspace=${encodeURIComponent(workspace.id)}` : undefined} />
    </WorkspaceShell>
  );
}
