import type { ReactNode } from 'react';
import type { LegalDocumentSnapshot } from '@salesmora/data/legal-evidence';
import { LegalDocument } from './legal-document';

export function ArchivedLegalDocument({ snapshot, announcement }: { snapshot: LegalDocumentSnapshot; announcement?: ReactNode }) {
  return <LegalDocument {...snapshot} announcement={announcement} sections={snapshot.sections.map(section => ({
    ...section,
    paragraphs: section.paragraphs.map(paragraph => paragraph.map((segment, index) => {
      const text = segment.strong ? <strong>{segment.text}</strong> : segment.text;
      return segment.href ? <a key={index} href={segment.href}>{text}</a> : <span key={index}>{text}</span>;
    })),
  }))} />;
}
