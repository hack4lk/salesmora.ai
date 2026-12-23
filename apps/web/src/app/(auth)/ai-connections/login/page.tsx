import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { aiProvider } from '../../../../server/ai-connections/runtime';
import { flowCookie, flowId } from '../../../../server/ai-connections/browser-flow';
import { getSession } from '../../../../server/auth/session';
import { LoginRoute } from '../../../../features/auth/login-screen/login-route';
import { PublicAuthPage } from '../../../../features/public-site/public-auth-page/public-auth-page';

export default async function ConnectionLogin({
  searchParams,
}: {
  searchParams: Promise<{ flow?: string | string[] }>;
}) {
  const flow = flowId.safeParse((await searchParams).flow);
  if (!aiProvider() || !flow.success || !(await cookies()).has(flowCookie(flow.data))) notFound();
  const returnTo = '/ai-connections/resume?flow=' + flow.data;
  if (await getSession()) redirect(returnTo);
  return (
    <PublicAuthPage>
      <LoginRoute returnTo={returnTo} />
    </PublicAuthPage>
  );
}
