import { notFound } from 'next/navigation';
import { readCurrentLegalDocuments } from '@salesmora/data/legal-gate';
import { ArchivedLegalDocument } from '../../../features/public-site/legal-document/archived-legal-document';
import { ProtectedFooter } from '../../../features/public-site/site-footer/protected-footer';
import { database } from '../../../server/workspaces/store';

export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

export default async function ArchivedLegalDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = database();
  const legal = await readCurrentLegalDocuments(db);
  if (!legal) notFound();
  const snapshot = id === legal.documents.termsDocumentId ? legal.snapshots.terms
    : id === legal.documents.privacyDocumentId ? legal.snapshots.privacy : null;
  if (!snapshot) notFound();
  return <><ArchivedLegalDocument snapshot={snapshot}/><ProtectedFooter/></>;
}
