import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { AdminFrame } from '../../components/admin-frame/admin-frame';
import { ConnectedAdminLegalChanges } from '../../components/admin-legal-changes/connected-admin-legal-changes';
import { AdminLegalNoticeCorrection } from '../../components/admin-legal-changes/admin-legal-notice-correction';
import { getAdminEnvironment } from '../../server/environment';
import { getAdminSession } from '../../server/get-admin-session';
import { AdminLegalPublicationError } from '../../server/admin-legal-publication';
import { adminLegal, legalChangesEnabled } from '../../server/admin-legal-runtime';

export const dynamic = 'force-dynamic';

export default async function AdminLegalChangesPage() {
  if (!legalChangesEnabled()) notFound();
  const requestHeaders = await headers();
  const session = await getAdminSession(requestHeaders);
  const email = requestHeaders.get('x-admin-access-email');
  if (!session || !email || session.user.email.toLowerCase() !== email.toLowerCase()) redirect('/sign-in');
  let model;
  try {
    model = await adminLegal.read(
      { userId: session.user.id, sessionId: session.session.id, accessEmail: email },
      { userAgent: requestHeaders.get('user-agent')?.slice(0, 2048) },
    );
  } catch (error) {
    if (error instanceof AdminLegalPublicationError && error.status === 401) redirect('/sign-in');
    if (!(error instanceof AdminLegalPublicationError && error.status === 403)) throw error;
    return <AdminFrame environment={getAdminEnvironment()} activeHref="/settings">
      <h1 id="admin-title">Legal changes access denied</h1>
      <p role="alert">Your current role cannot read legal changes.</p>
    </AdminFrame>;
  }
  return <AdminFrame environment={getAdminEnvironment()} activeHref="/settings" contentWidth="wide">
    {model.enabled ? <><ConnectedAdminLegalChanges {...model} />
      {model.canManage && <AdminLegalNoticeCorrection methods={model.methods} />}
    </> : <>
      <h1 id="admin-title">Legal document changes</h1>
      <p>The legal acceptance gate is disabled. Document activation requires a separately approved release.</p>
    </>}
  </AdminFrame>;
}
