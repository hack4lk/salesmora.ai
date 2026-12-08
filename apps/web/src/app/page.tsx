import { HomePage } from '../features/public-site/home-page/home-page';
import { publicSiteLinks } from '../features/public-site/public-site-links';
import { publicPageMetadata } from '../features/public-site/public-metadata';

export const metadata = publicPageMetadata.home;

export default function PublicHomePage() {
  return <HomePage links={publicSiteLinks} year={new Date().getUTCFullYear()} />;
}
