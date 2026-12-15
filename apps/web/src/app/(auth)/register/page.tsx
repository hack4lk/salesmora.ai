import { stripeLiveMode, workspaceBillingEnabled } from '@salesmora/data';
import { readRegistrationDocuments } from '@salesmora/data/legal-gate';
import { readPublicLegalChange } from '@salesmora/data/legal-publication';
import { invitationReturnPath } from '../../../server/invitations/context';
import { redirect } from 'next/navigation';
import { getSession } from '../../../server/auth/session';
import { RegistrationRoute } from '../../../features/auth/registration-screen/registration-route';
import { PublicAuthPage } from '../../../features/public-site/public-auth-page/public-auth-page';
import { publicPageMetadata } from '../../../features/public-site/public-metadata';
import { database } from '../../../server/workspaces/store';
import { legalChangeNoticeData } from '../../../features/public-site/legal-change-notice/legal-change-notice-data';
import { upcomingRegistrationDocuments } from '../../../features/auth/registration-form/registration-documents';

export const metadata = publicPageMetadata.register;

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ plan?: string | string[] }> }) {
  if (await getSession({ allowPendingLegal: true })) redirect(await invitationReturnPath() ?? '/setup');
  const { plan } = await searchParams;
  const documents = await readRegistrationDocuments(database());
  const change = await readPublicLegalChange(database());
  return <PublicAuthPage><RegistrationRoute billingEnabled={workspaceBillingEnabled()} liveBilling={stripeLiveMode()} initialPlanQuery={plan} documents={documents}
    upcomingDocuments={change ? upcomingRegistrationDocuments(legalChangeNoticeData(change)) : undefined} /></PublicAuthPage>;
}
