import { LegalDocument } from '../legal-document/legal-document';
import { termsDocumentData } from './terms-document.data';
import type { ReactNode } from 'react';

export function TermsDocument({ announcement }: { announcement?: ReactNode }) {
  return <LegalDocument {...termsDocumentData} announcement={announcement} />;
}
