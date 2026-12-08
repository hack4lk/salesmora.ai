import type { readPublicLegalChange } from '@salesmora/data/legal-publication';
import type { LegalChangeNoticeProps } from './legal-change-notice';

export function legalChangeNoticeData(change: NonNullable<Awaited<ReturnType<typeof readPublicLegalChange>>>): LegalChangeNoticeProps {
  const path = `/legal-changes/${change.id}/documents`;
  return {
    status: change.status,
    effectiveDate: `${new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(change.effectiveAt)} UTC`,
    ...(change.termsChanged ? { termsHref: `${path}/${change.termsDocumentId}` } : {}),
    ...(change.privacyChanged ? { privacyHref: `${path}/${change.privacyDocumentId}` } : {}),
  };
}
