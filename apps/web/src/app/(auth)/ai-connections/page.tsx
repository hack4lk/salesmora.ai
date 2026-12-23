import { aiConnectionsQuerySchema } from '@salesmora/contracts';
import { AuthorizationAccessError, readAIConnectionsPage, workspaceBillingEnabled } from '@salesmora/data';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { AIConnectionsPage } from '../../../features/ai-connections/ai-connections-page/ai-connections-page';
import { pageTitle } from '../../../features/ai-connections/ai-connections-page/ai-connections-page.data';
import { WorkspaceShell } from '../../../features/workspace/workspace-shell/workspace-shell';
import { mcpProvider } from '../../../server/ai-connections/runtime';
import { auth } from '../../../server/auth/auth';
import { getSession } from '../../../server/auth/session';
import {
  permissionsForWorkspace,
  workspaceCapabilities,
  workspaceNavigationPages,
} from '../../../server/authorization/permissions';
import { database, findWorkspace } from '../../../server/workspaces/store';

export const metadata = { title: pageTitle };

async function signOut() {
  'use server';
  await auth.api.signOut({ headers: await headers() });
  redirect('/login');
}

export default async function WorkspaceAIConnections({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string | string[] }>;
}) {
  const session = await getSession();
  if (!session) redirect('/login');
  const { workspace: requested } = await searchParams;
  if (
    requested !== undefined &&
    (typeof requested !== 'string' || !aiConnectionsQuerySchema.shape.workspace.safeParse(requested).success)
  )
    notFound();
  const workspace = await findWorkspace(session.user.id, requested);
  if (!workspace) {
    if (requested) notFound();
    redirect('/setup');
  }
  const db = database();
  const { data, context } = await readAIConnectionsPage(
    db,
    { workspaceId: workspace.id, userId: session.user.id },
    await permissionsForWorkspace(workspace.id, db),
  ).catch((error) => {
    if (error instanceof AuthorizationAccessError) notFound();
    throw error;
  });
  const capabilities = workspaceCapabilities(context);
  return (
    <WorkspaceShell
      currentPage="ai-connections"
      contentWidth="full"
      workspaceId={workspace.id}
      workspaceName={workspace.businessName}
      user={{ name: session.user.name, email: session.user.email, role: context.membership.role }}
      authorizedPages={await workspaceNavigationPages(context)}
      billingAvailable={capabilities.billing && workspaceBillingEnabled()}
      ganttAvailable={capabilities.readGantt}
      jobNotificationsAvailable={capabilities.jobNotifications}
      permissionsAvailable={capabilities.permissions}
      onSignOut={signOut}
    >
      <AIConnectionsPage state="ready" initial={data} serverUrl={mcpProvider()?.resource} />
    </WorkspaceShell>
  );
}
