'use client';

import Image from 'next/image';
import { StatusBadge } from '@salesmora/ui';
import { useFormReady } from '../../auth/use-form-ready';
import { integrationCatalogData as copy, integrationDefinitions, isIntegrationAvailable, type IntegrationId } from './integration-catalog.data';

type ConnectionStatus = Exclude<keyof typeof copy.statuses, 'paused-by-plan'>;

export type IntegrationCatalogEntry = {
  id: IntegrationId;
  status: ConnectionStatus;
  hasConfiguration?: boolean;
  setupOnly?: boolean;
  deliveryIssueCount?: number;
};

export type IntegrationCatalogProps = {
  entries: readonly IntegrationCatalogEntry[];
  paid: boolean;
  canManage: boolean;
  billingHref?: string;
  onOpen: (id: IntegrationId) => void;
};

export function IntegrationCatalog({ entries, paid, canManage, billingHref, onOpen }: IntegrationCatalogProps) {
  const actionsReady = useFormReady();
  const hasReleasedIntegrations = entries.some(entry => isIntegrationAvailable(entry.status));
  if (!entries.length) return <p className="m-0 text-sm text-muted">{copy.empty}</p>;

  return (
    <div className="grid min-w-0 gap-5">
      {!paid && hasReleasedIntegrations && (
        <aside className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-canvas p-4 sm:p-5">
          {!billingHref && <p className="m-0 text-sm text-muted">{copy.billingContact}</p>}
          {billingHref && (
            <a href={billingHref} className="seafoam-action inline-flex min-h-11 items-center justify-center rounded-xl px-4 py-2 text-sm font-semibold focus-visible:focus-ring">
              {copy.viewPlans}
            </a>
          )}
        </aside>
      )}
      <ul role="list" aria-label={copy.label} className="m-0 grid min-w-0 list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map(entry => {
          const { id, hasConfiguration, deliveryIssueCount = 0 } = entry;
          const integration = integrationDefinitions[id];
          const released = isIntegrationAvailable(entry.status);
          const status = paid || !released ? entry.status : hasConfiguration ? 'paused-by-plan' : undefined;
          const action = !released || !paid || !canManage ? copy.actions.details
            : status === 'enabled' ? (entry.setupOnly ? copy.actions.manageSetup : copy.actions.manage)
            : status === 'reconnect' ? copy.actions.reconnect
            : entry.setupOnly ? copy.actions.setup
            : copy.actions.enable;
          const showIssues = released && paid && deliveryIssueCount > 0;

          return (
            <li key={id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-paper">
              {!paid && released && (
                <p className="m-0 border-b border-line bg-seafoam px-4 py-3 text-sm font-semibold text-ink sm:px-5">
                  {copy.paidAvailability}
                </p>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-5">
                <div className="flex min-h-10 items-center">
                  <Image {...integration.logo} alt="" unoptimized className="h-auto max-h-10 w-auto max-w-36 object-contain" />
                </div>
                <div className="min-w-0">
                  <h2 className="m-0 text-lg font-semibold text-ink wrap-anywhere">{integration.name}</h2>
                  <p className="mb-0 mt-1 text-sm leading-6 text-muted">{integration.description}</p>
                </div>
                {status === 'enabled'
                  ? <div className="self-start"><StatusBadge label={copy.statuses.enabled} tone="success" /></div>
                  : status && <p className="m-0 self-start rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-ink">
                    {copy.statuses[status]}
                  </p>}
                {showIssues && <p className="m-0 text-sm font-semibold text-ink">{copy.deliveryIssues(deliveryIssueCount)}</p>}
                <button type="button" disabled={!actionsReady} onClick={() => onOpen(id)} aria-label={copy.actionLabel(action, integration.name)}
                  className="mt-auto min-h-11 max-w-full cursor-pointer self-start rounded-xl border border-line bg-paper px-4 py-2 text-sm font-semibold text-ink wrap-anywhere enabled:hover:bg-canvas focus-visible:focus-ring disabled:cursor-wait">
                  {action}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
