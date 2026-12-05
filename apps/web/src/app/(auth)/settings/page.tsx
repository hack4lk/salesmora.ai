import { workspaceChatAvailable } from '../../../server/chat/config';
import { AuthorizationAccessError } from '@salesmora/data';
import type { BusinessProfileDetails } from '@salesmora/contracts';
import { revalidatePath } from 'next/cache';
import { redirect, notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { getSession } from '../../../server/auth/session';
import { auth } from '../../../server/auth/auth';
import { findWorkspace } from '../../../server/workspaces/store';
import { updateBusinessProfile, workspaceSettings } from '../../../server/workspaces/settings';
import { authorize } from '@salesmora/domain';
import { workspaceCapabilities, workspaceNavigationPages } from '../../../server/authorization/permissions';
import { WorkspaceShell } from '../../../features/workspace/workspace-shell/workspace-shell';
import { SettingsOverview } from '../../../features/settings/settings-overview/settings-overview';
import { settingsOverviewData as copy } from '../../../features/settings/settings-overview/settings-overview.data';

export const metadata = { title: copy.documentTitle };
async function signOut() {
  'use server';
  await auth.api.signOut({ headers: await headers() });
  redirect('/login');
}
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ workspace?: string }> }) {
  const session = await getSession();
  if (!session) redirect('/login');
  const { workspace: workspaceId } = await searchParams;
  if (workspaceId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceId)) notFound();
  const workspace = await findWorkspace(session.user.id, workspaceId);
  if (!workspace) { if (workspaceId) notFound(); redirect('/setup'); }
  const { context, profile } = await workspaceSettings(session.user.id, workspace.id).catch(error => { if (error instanceof AuthorizationAccessError) redirect(`/settings/account?workspace=${encodeURIComponent(workspace.id)}`); throw error; });
  const selectedWorkspace = workspace.id;
  const expected = profile && {
    businessName: profile.businessName, businessType: profile.businessType,
    postalCode: profile.postalCode, serviceRange: profile.serviceRange,
  };
  async function saveBusinessProfile(values: BusinessProfileDetails) {
    'use server';
    const actor = await getSession();
    if (!actor || !expected) return 'denied' as const;
    try {
      const result = await updateBusinessProfile(actor.user.id, selectedWorkspace, expected, values);
      if (result === 'saved') revalidatePath('/settings');
      return result;
    } catch (error) {
      if (error instanceof AuthorizationAccessError) return 'denied' as const;
      throw error;
    }
  }
  const capabilities = workspaceCapabilities(context);
  return <WorkspaceShell chatEnabled={await workspaceChatAvailable(workspace.id)} chatSurface="settings.overview" currentPage="settings" billingAvailable={capabilities.billing} jobNotificationsAvailable={capabilities.jobNotifications} permissionsAvailable={capabilities.permissions} ganttAvailable={capabilities.readGantt} authorizedPages={await workspaceNavigationPages(context)} assistantAvailable={capabilities.assistant} contentWidth="full" workspaceId={workspace.id} workspaceName={workspace.businessName} user={{ name: session.user.name, email: session.user.email, role: context.membership.role }} onSignOut={signOut}>
    <SettingsOverview key={`settings-overview-${workspace.id}`} saveBusinessProfileAction={profile && authorize(context, { permission: 'settings.business.update' }).allowed ? saveBusinessProfile : undefined}
      teamSettingsHref={profile ? `/settings/team?workspace=${encodeURIComponent(workspace.id)}` : undefined} servicesSettingsHref={profile ? `/settings/services?workspace=${encodeURIComponent(workspace.id)}` : undefined} leadsSettingsHref={capabilities.leadSettings ? `/settings/leads?workspace=${encodeURIComponent(workspace.id)}` : undefined} jobNotificationsHref={capabilities.jobNotifications ? `/settings/job-notifications?workspace=${encodeURIComponent(workspace.id)}` : undefined} accountHref={`/settings/account?workspace=${encodeURIComponent(workspace.id)}`} billingHref={capabilities.billing ? `/settings/billing?workspace=${encodeURIComponent(workspace.id)}` : undefined} aiUsageHref={context.membership.role === 'owner' ? `/settings/ai-usage?workspace=${encodeURIComponent(workspace.id)}` : undefined} workspaceName={workspace.businessName} profile={profile} workOrdersHref={profile ? `/settings/work-orders?workspace=${encodeURIComponent(workspace.id)}` : undefined} estimatesHref={authorize(context, { permission: 'settings.business.read' }).allowed ? `/settings/estimates?workspace=${encodeURIComponent(workspace.id)}` : undefined} permissionsHref={capabilities.permissions ? `/settings/permissions?workspace=${encodeURIComponent(workspace.id)}` : undefined} />
  </WorkspaceShell>;
}
