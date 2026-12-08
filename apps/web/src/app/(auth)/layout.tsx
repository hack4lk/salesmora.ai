import type { ReactNode } from 'react';
import { getSession } from '../../server/auth/session';
import { ApiViewerProvider } from '../../features/api/api-query-provider';
import { LegalGateWatcher } from '../../features/auth/legal-acceptance-page/legal-gate-watcher';
import { WorkspaceFeatureGuideProvider } from '../../features/onboarding/feature-guide/workspace-feature-guide';

export default async function AuthenticatedLayout({ children }: { children: ReactNode }) {
  const session = await getSession({ allowPendingLegal: true });
  const viewerId = session?.user.id ?? null;
  return (
    <ApiViewerProvider viewerId={viewerId}>
      {session && <LegalGateWatcher />}
      <WorkspaceFeatureGuideProvider key={viewerId} viewerId={viewerId} autoOpen={process.env.FEATURE_GUIDE_AUTO_OPEN !== 'false'}>
        {children}
      </WorkspaceFeatureGuideProvider>
    </ApiViewerProvider>
  );
}
