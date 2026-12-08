'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkspaceRole } from '@salesmora/contracts';
import { apiRequest } from '../../api/api-request';
import { apiQueryKeys, retryApiQuery } from '../../api/api-query';
import { featureGuideSlides, type GuideAccess } from './feature-guide-slides';

const Viewer = createContext<{ id: string | null; autoOpen: boolean }>({ id: null, autoOpen: false });
const endpoint = '/api/account/feature-guide';

export function WorkspaceFeatureGuideProvider({ viewerId, autoOpen, children }: {
  viewerId: string | null; autoOpen: boolean; children: ReactNode;
}) {
  return <Viewer.Provider value={{ id: viewerId, autoOpen }}>{children}</Viewer.Provider>;
}

export function useWorkspaceFeatureGuide(role: WorkspaceRole, access: GuideAccess, disabled: boolean) {
  const { id: viewerId, autoOpen } = useContext(Viewer);
  const client = useQueryClient();
  const [manualOpen, setManualOpen] = useState(false);
  const { pages, billing, permissions } = access;
  const slides = useMemo(() => viewerId && !disabled
    ? featureGuideSlides(role, { pages, billing, permissions })
    : [], [viewerId, disabled, role, pages, billing, permissions]);
  const available = slides.length > 0;
  const queryKey = apiQueryKeys.account(viewerId ?? '', 'feature-guide');
  const { data: seen } = useQuery({
    queryKey,
    enabled: available && autoOpen,
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: ({ signal }) => apiRequest(endpoint, {
      signal,
      failureMessage: 'Could not load the feature guide preference.',
      parse: raw => {
        if (!raw || typeof raw !== 'object' || !('viewerId' in raw) || raw.viewerId !== viewerId ||
          !('seen' in raw) || typeof raw.seen !== 'boolean') throw new Error('Invalid feature guide preference.');
        return raw.seen;
      },
    }),
  });
  const { mutate } = useMutation({
    mutationFn: (accountId: string) => apiRequest(endpoint, {
      method: 'PUT',
      body: { viewerId: accountId },
      failureMessage: 'Could not save the feature guide preference.',
      parse: () => undefined,
    }),
    retry: retryApiQuery,
  });

  function close() {
    setManualOpen(false);
    if (!viewerId || client.getQueryData(queryKey) === true) return;
    // A slow GET must not reopen the guide after a manual replay was dismissed.
    void client.cancelQueries({ queryKey, exact: true });
    client.setQueryData(queryKey, true);
    mutate(viewerId);
  }

  return { slides, available, open: available && (manualOpen || (autoOpen && seen === false)), replay: () => setManualOpen(true), close };
}
