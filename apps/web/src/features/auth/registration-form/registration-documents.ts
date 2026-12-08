import type { RegistrationDocuments } from '@salesmora/contracts';
import { registrationScreenData as copy } from '../registration-screen/registration-screen.data';
import type { LegalChangeNoticeProps } from '../../public-site/legal-change-notice/legal-change-notice';
import type { UpcomingRegistrationDocuments } from './registration-form';

export function registrationDocumentLinks(documents?: RegistrationDocuments | null) {
  return documents
    ? { termsHref: `/legal-documents/${documents.termsDocumentId}`, privacyHref: `/legal-documents/${documents.privacyDocumentId}` }
    : { termsHref: copy.termsHref, privacyHref: copy.privacyHref };
}

export function upcomingRegistrationDocuments(notice: LegalChangeNoticeProps): UpcomingRegistrationDocuments {
  const effectiveDate = notice.effectiveDate;
  if (notice.termsHref) return { effectiveDate, termsHref: notice.termsHref, privacyHref: notice.privacyHref };
  if (notice.privacyHref) return { effectiveDate, privacyHref: notice.privacyHref };
  throw Error('A published legal change must update at least one document');
}
