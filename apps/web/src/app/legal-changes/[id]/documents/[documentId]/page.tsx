import { notFound } from 'next/navigation';
import { legalDocumentSnapshotSchema } from '@salesmora/data/legal-evidence';
import { readPublicLegalChange } from '@salesmora/data/legal-publication';
import { LegalChangeNotice } from '../../../../../features/public-site/legal-change-notice/legal-change-notice';
import { legalChangeNoticeData } from '../../../../../features/public-site/legal-change-notice/legal-change-notice-data';
import { ArchivedLegalDocument } from '../../../../../features/public-site/legal-document/archived-legal-document';
import { PublicAuthPage } from '../../../../../features/public-site/public-auth-page/public-auth-page';
import { database } from '../../../../../server/workspaces/store';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default async function PublishedChangeDocument({ params }: { params: Promise<{ id: string; documentId: string }> }) {
  const { id, documentId } = await params;
  const db = database();
  const change = await readPublicLegalChange(db, id);
  if (!change || !((change.termsChanged && change.termsDocumentId === documentId)
    || (change.privacyChanged && change.privacyDocumentId === documentId))) notFound();
  const document = await db('legalDocumentVersions').where({ id: documentId }).first<{ snapshot: unknown }>('snapshot');
  if (!document) notFound();
  const snapshot = legalDocumentSnapshotSchema.parse(document.snapshot);
  return <PublicAuthPage><ArchivedLegalDocument snapshot={snapshot}
    announcement={<LegalChangeNotice {...legalChangeNoticeData(change)} />}/></PublicAuthPage>;
}
