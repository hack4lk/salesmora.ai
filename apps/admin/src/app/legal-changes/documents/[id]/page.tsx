import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { AdminFrame } from '../../../../components/admin-frame/admin-frame';
import { getAdminLegalPublicOrigin } from '../../../../server/auth-config';
import { getAdminEnvironment } from '../../../../server/environment';
import { getAdminSession } from '../../../../server/get-admin-session';
import { AdminLegalPublicationError } from '../../../../server/admin-legal-publication';
import { adminLegal, legalChangesEnabled } from '../../../../server/admin-legal-runtime';

export const dynamic = 'force-dynamic';

export default async function AdminLegalDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  if (!legalChangesEnabled()) notFound();
  const requestHeaders = await headers();
  const session = await getAdminSession(requestHeaders);
  const email = requestHeaders.get('x-admin-access-email');
  if (!session || !email || session.user.email.toLowerCase() !== email.toLowerCase()) redirect('/sign-in');
  let document;
  try {
    document = await adminLegal.readDocument(
      { userId: session.user.id, sessionId: session.session.id, accessEmail: email }, (await params).id,
      { userAgent: requestHeaders.get('user-agent')?.slice(0, 2048) },
    );
  } catch (error) {
    if (error instanceof AdminLegalPublicationError && error.status === 401) redirect('/sign-in');
    if (error instanceof AdminLegalPublicationError && (error.status === 400 || error.status === 404)) notFound();
    if (!(error instanceof AdminLegalPublicationError && error.status === 403)) throw error;
    return <AdminFrame environment={getAdminEnvironment()} activeHref="/settings">
      <h1 id="admin-title">Legal document access denied</h1>
      <p role="alert">Your current role cannot read legal documents.</p>
    </AdminFrame>;
  }
  const { snapshot } = document;
  const origin = getAdminLegalPublicOrigin();
  return <AdminFrame environment={getAdminEnvironment()} activeHref="/settings" contentWidth="wide">
    <article>
      <h1 id="admin-title">{snapshot.title}</h1>
      <p>Archived preview · version {document.version}</p>
      <p>{snapshot.metadata}</p>
      {snapshot.notice && <section><h2>{snapshot.notice.title}</h2><p>{snapshot.notice.description}</p></section>}
      {snapshot.sections.map(section => <section key={section.id} id={section.id}>
        <h2>{section.title}</h2>
        {section.paragraphs.map((paragraph, index) => <p key={index}>{paragraph.map((segment, part) => {
          const text = segment.strong ? <strong>{segment.text}</strong> : segment.text;
          return segment.href ? <a key={part} href={segment.href.startsWith('/') ? new URL(segment.href, origin).href : segment.href}>{text}</a>
            : <span key={part}>{text}</span>;
        })}</p>)}
      </section>)}
    </article>
  </AdminFrame>;
}
