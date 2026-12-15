import { notFound, redirect } from 'next/navigation';
import { authorize } from '@salesmora/domain';
import { workspaceBillingEnabled } from '@salesmora/data';
import { readLegalGateStatus } from '@salesmora/data/legal-gate';
import { LegalAcceptanceRoute } from '../../../features/auth/legal-acceptance-page/legal-acceptance-route';
import { getSession } from '../../../server/auth/session';
import { workspaceAuthorization } from '../../../server/authorization/permissions';
import { database, findWorkspaceRecord } from '../../../server/workspaces/store';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Review your agreements', robots: { index: false, follow: false } };

export default async function LegalAcceptancePage() {
  const session = await getSession({ allowPendingLegal: true });
  if (!session) redirect('/login');
  const db = database();
  const legal = await readLegalGateStatus(db, session.user.id);
  if (!legal.enabled || legal.accepted) redirect('/setup');
  const documents = await db('legalDocumentVersions')
    .whereIn('id', [legal.termsDocumentId, legal.privacyDocumentId])
    .select<{ id: string; kind: string; version: string }[]>('id', 'kind', 'version');
  const terms = documents.find(document => document.id === legal.termsDocumentId && document.kind === 'terms');
  const privacy = documents.find(document => document.id === legal.privacyDocumentId && document.kind === 'privacy');
  if (!terms || !privacy) throw Error('Required legal documents are unavailable');
  const workspace = await findWorkspaceRecord(session.user.id);
  const activeWorkspace = workspace && !workspace.suspendedAt ? workspace : undefined;
  const context = activeWorkspace ? await workspaceAuthorization(session.user.id, activeWorkspace.id) : undefined;
  if (activeWorkspace && !context) notFound();
  const owner = activeWorkspace?.ownerId === session.user.id;
  const canDelete = context && (context.membership.role !== 'owner' || authorize(context, { permission: 'workspace.delete' }).allowed);
  const workspaceQuery = activeWorkspace ? `?workspace=${encodeURIComponent(activeWorkspace.id)}` : '';
  return <LegalAcceptanceRoute
    terms={{ id: terms.id, version: terms.version, href: `/legal-documents/${terms.id}` }}
    privacy={{ id: privacy.id, version: privacy.version, href: `/legal-documents/${privacy.id}` }}
    cancellationHref={owner && workspaceBillingEnabled() ? `/settings/billing${workspaceQuery}` : undefined}
    deletionHref={canDelete ? `/settings/account${workspaceQuery}` : undefined}
    deletionSupportHref={!workspace ? 'mailto:info@karpukcreative.com?subject=Account%20deletion%20request' : undefined}
    exportHref={owner && session.user.emailVerified ? 'mailto:info@karpukcreative.com?subject=Workspace%20export%20request' : undefined}
    supportHref="mailto:info@karpukcreative.com"
  />;
}
