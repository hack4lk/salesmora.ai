'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { IntegrationCatalog } from '../integration-catalog/integration-catalog';
import type { IntegrationId } from '../integration-catalog/integration-catalog.data';
import { IntegrationSetupDrawer, type IntegrationSetupAction, type IntegrationSetupState } from '../integration-setup-drawer/integration-setup-drawer';
import { integrationsPageData as copy } from './integrations-page.data';

export type IntegrationsPageEntry = IntegrationSetupState & {
  id: IntegrationId;
  deliveryIssueCount?: number;
};

export type IntegrationsPageProps = {
  integrations: readonly IntegrationsPageEntry[];
  paid: boolean;
  canManage: boolean;
  billingHref?: string;
  initialIntegration?: IntegrationId;
  connectionResult?: 'cancelled' | 'failed';
  mailchimpWorkspaceId?: string;
  /** The host supplies authorized state and refreshes it when an action completes. */
  onAction?: (id: IntegrationId, action: IntegrationSetupAction) => Promise<'complete' | 'cancelled' | 'failed' | { authorizationUrl: string }>;
};

export function IntegrationsPage({ integrations, paid, canManage, billingHref, initialIntegration, connectionResult, mailchimpWorkspaceId, onAction }: IntegrationsPageProps) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(initialIntegration);
  const [initialResult, setInitialResult] = useState(connectionResult);
  const selected = integrations.find(integration => integration.id === selectedId);
  const entries = integrations.map(({ id, status, hasConfiguration, setupOnly, deliveryIssueCount, issues }) => ({
    id, status, hasConfiguration, setupOnly, deliveryIssueCount: deliveryIssueCount ?? issues?.length,
  }));

  return (
    <div className="grid min-w-0 gap-6">
      <header>
        <h1 className="m-0 text-heading font-semibold text-ink sm:text-heading-lg">{copy.title}</h1>
        <p className="mb-0 mt-2 text-base leading-6 text-muted">{copy.description}</p>
      </header>
      <IntegrationCatalog entries={entries} paid={paid} canManage={canManage && !!onAction} billingHref={billingHref} onOpen={setSelectedId} />
      {selected && (
        <IntegrationSetupDrawer
          id={selected.id}
          open
          state={selected}
          paid={paid}
          canManage={canManage}
          billingHref={billingHref}
          onAction={onAction && (async action => {
            if (selected.id === 'mailchimp' && action.type === 'connect-api-key' && mailchimpWorkspaceId) {
              // Use a private endpoint so Next's Server Action tracing never receives the credential.
              const response = await fetch('/api/integrations/mailchimp/api-key', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ workspaceId: mailchimpWorkspaceId, apiKey: action.apiKey }),
              });
              if (!response.ok) return 'failed';
              router.refresh();
              return 'complete';
            }
            const result = await onAction(selected.id, action);
            if (typeof result === 'string') return result;
            window.location.assign(result.authorizationUrl);
            return 'complete';
          })}
          connectionResult={selectedId === initialIntegration ? initialResult : undefined}
          onClose={() => { setSelectedId(undefined); setInitialResult(undefined); }}
        />
      )}
    </div>
  );
}
