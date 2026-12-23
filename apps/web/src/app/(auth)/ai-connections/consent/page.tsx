import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { aiConsentWorkspace, AuthorizationAccessError } from '@salesmora/data';
import { aiConnectionGrants } from '@salesmora/domain';
import { aiProvider } from '../../../../server/ai-connections/runtime';
import { flowCookie, flowId, readFlow } from '../../../../server/ai-connections/browser-flow';
import { getSession } from '../../../../server/auth/session';
import { authorizedWorkspace } from '../../../../server/authorization/permissions';
import { database } from '../../../../server/workspaces/store';
import { ConnectionReview } from '../../../../features/ai-connections/connection-review/connection-review';

export default async function ConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ flow?: string | string[]; workspace?: string | string[] }>;
}) {
  const provider = aiProvider();
  const params = await searchParams;
  const flow = flowId.safeParse(params.flow);
  if (!provider || !flow.success || params.workspace !== undefined) notFound();
  const signed = readFlow((await cookies()).get(flowCookie(flow.data))?.value);
  const session = await getSession();
  const request = signed && session ? await provider.reviewConsent(signed, session.session.id) : undefined;
  if (!session || !request)
    return (
      <main className="p-6">
        <p role="alert">This connection request is invalid or expired. Start again in your AI app.</p>
      </main>
    );

  const userId = session.user.id;
  const workspace = await aiConsentWorkspace(database(), userId, request.application);
  const review = workspace
    ? await authorizedWorkspace(userId, workspace.id, false, async (_, context) => ({
        workspaceId: context.workspaceId,
        workspaceName: workspace.name,
        role: context.membership.role.charAt(0).toUpperCase() + context.membership.role.slice(1),
        grants: aiConnectionGrants(context),
      })).catch((error) => {
        if (error instanceof AuthorizationAccessError) notFound();
        throw error;
      })
    : undefined;
  return (
    <main className="grid min-h-screen place-items-center bg-canvas p-4">
      <ConnectionReview
        flow={flow.data}
        account={session.user.email}
        application={request.application}
        review={review}
      />
    </main>
  );
}
