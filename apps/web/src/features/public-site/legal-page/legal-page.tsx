import { PrivacyDocument } from '../privacy-document/privacy-document';
import { SiteFooter, type SiteFooterProps } from '../site-footer/site-footer';
import { SiteHeader, type SiteHeaderProps } from '../site-header/site-header';
import { TermsDocument } from '../terms-document/terms-document';
import styles from '../site-skip-link.module.css';
import { LegalChangeNotice, type LegalChangeNoticeProps } from '../legal-change-notice/legal-change-notice';
import { ArchivedLegalDocument } from '../legal-document/archived-legal-document';
import type { LegalDocumentSnapshot } from '@salesmora/data/legal-evidence';

export interface LegalPageProps {
  document: 'terms' | 'privacy';
  links: SiteHeaderProps['links'] & Extract<SiteFooterProps, { context: 'marketing' }>['links'];
  year: number;
  upcomingChange?: LegalChangeNoticeProps;
  snapshot?: LegalDocumentSnapshot;
}

export function LegalPage({ document, links, year, upcomingChange, snapshot }: LegalPageProps) {
  const announcement = upcomingChange ? <LegalChangeNotice {...upcomingChange} /> : undefined;
  return (
    <>
      <a href="#main" className={styles.skip}>Skip to content</a>
      <SiteHeader links={links} />
      {snapshot ? <ArchivedLegalDocument snapshot={snapshot} announcement={announcement} />
        : document === 'terms' ? <TermsDocument announcement={announcement} /> : <PrivacyDocument announcement={announcement} />}
      <SiteFooter context="marketing" links={links} year={year} currentPage={document} />
    </>
  );
}
