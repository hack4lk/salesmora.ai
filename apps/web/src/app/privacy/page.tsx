import { LegalPage } from '../../features/public-site/legal-page/legal-page';
import { publicSiteLinks } from '../../features/public-site/public-site-links';
import { publicPageMetadata } from '../../features/public-site/public-metadata';
import { legalChangeNoticeData } from '../../features/public-site/legal-change-notice/legal-change-notice-data';
import { readPublicLegalPage } from '../../features/public-site/legal-page/legal-page-data';
import { database } from '../../server/workspaces/store';

export const metadata = publicPageMetadata.privacy;
export const dynamic = 'force-dynamic';

export default async function PrivacyPage() {
  const { current, upcoming: change } = await readPublicLegalPage(database());
  return <LegalPage document="privacy" links={publicSiteLinks} year={new Date().getUTCFullYear()}
    snapshot={current?.snapshots.privacy}
    upcomingChange={change?.privacyChanged ? legalChangeNoticeData(change) : undefined} />;
}
