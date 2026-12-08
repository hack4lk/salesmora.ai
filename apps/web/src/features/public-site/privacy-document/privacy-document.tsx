import { LegalDocument } from '../legal-document/legal-document';
import { privacyDocumentData } from './privacy-document.data';
import type { ReactNode } from 'react';

export function PrivacyDocument({ announcement }: { announcement?: ReactNode }) {
  return <LegalDocument {...privacyDocumentData} announcement={announcement} />;
}
