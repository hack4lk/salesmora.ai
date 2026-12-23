'use client';

import { useId, useState } from 'react';
import type { AIApplication, AIConsentDecision, AIModuleGrants } from '@salesmora/contracts';
import type { aiConnectionGrants } from '@salesmora/domain';
import { SeafoamButton } from '@salesmora/ui';
import { aiConsentData as copy } from './ai-consent.data';

const readAccess = [
  ['intake.read', copy.intakeAccess, copy.intakeAction],
  ['customers.read', copy.customerAccess, copy.customerAction],
  ['estimates.read', copy.estimateAccess, copy.estimateAction, copy.assignedEstimateAction],
  ['invoices.read', copy.invoiceAccess, copy.invoiceAction],
  ['jobs.read', copy.jobAccess, copy.jobAction, copy.assignedJobAction],
  ['calendar.read', copy.calendarAccess, copy.calendarAction, copy.calendarAction],
  ['workorders.read', copy.workOrderAccess, copy.workOrderAction, copy.assignedWorkOrderAction],
  ['materials.read', copy.materialAccess, copy.materialAction],
  ['workflows.read', copy.workflowAccess, copy.workflowAction],
  ['reports.read', copy.reportAccess, copy.reportAction, copy.assignedReportAction],
  ['leadCapture.read', copy.leadCaptureAccess, copy.leadCaptureAction],
  ['integrations.read', copy.integrationsAccess, copy.integrationsAction],
  ['home.access', copy.homeAccess, copy.homeAction, copy.assignedHomeAction],
  ['settings.business.read', copy.serviceSettingsAccess, copy.serviceSettingsAction],
] as const;

export interface AIConsentProps {
  requestId: string;
  workspaceId: string;
  workspaceName: string;
  account: string;
  role: string;
  application: AIApplication;
  grants: ReturnType<typeof aiConnectionGrants>;
  pending?: boolean;
  onDecision: (decision: AIConsentDecision) => void;
}

const leadActions = Object.entries(copy.actions) as Array<[keyof typeof copy.actions, string]>;
const actionList = new Intl.ListFormat('en');
const customerActions = Object.entries(copy.customerActions) as Array<[keyof typeof copy.customerActions, string]>;
const moduleActions = {
  'intake.read': copy.intakeDismissalActions,
  'calendar.read': copy.calendarVisitActions,
  'integrations.read': copy.integrationSetupActions,
  'workflows.read': copy.workflowActions,
  'estimates.read': copy.estimateDraftActions,
  'invoices.read': copy.invoiceDraftActions,
  'workorders.read': copy.workOrderDraftActions,
  'jobs.read': copy.jobManagementActions,
  'materials.read': copy.materialManagementActions,
  'leadCapture.read': copy.leadCaptureDraftActions,
  'settings.business.read': copy.serviceManagementActions,
};

function customerDescription(
  grants: AIConsentProps['grants'],
  searchDescription: string,
) {
  const actions = customerActions.filter(([permission]) => grants[permission]).map(([, label]) => label);
  const description = actionList.format([searchDescription, ...actions]) + '.';
  return grants['customers.update'] ? `${description} ${copy.customerEmailChange}` : description;
}

function leadDescription(grants: AIConsentProps['grants']) {
  const sentences = (['workspace', 'assigned'] as const).flatMap((scope) => {
    const actions = leadActions.filter(([permission]) => grants[permission] === scope).map(([, label]) => label);
    if (!actions.length) return [];
    return [`For ${copy[scope]}, ${actionList.format(actions)}.`];
  });
  if (grants['leads.create']) sentences.push(`${copy.createLead}.`);
  const exportScope = grants['leads.export'];
  if (exportScope === 'workspace' || exportScope === 'assigned') {
    sentences.push(`${copy.exportLead} ${exportScope === 'workspace' ? copy.workspace : copy.assigned}.`);
  }
  return sentences.join(' ');
}

function reportDescription(grants: AIConsentProps['grants'], description?: string) {
  const actions = description ? [description] : [];
  if (grants['reports.leads.intake.detail']) actions.push(copy.filteredReportAction);
  const scope = grants['reports.leads.export'];
  if (scope && grants['leads.export'])
    actions.push(`${copy.reportExportAction} for ${scope === 'assigned' ? copy.assigned : copy.workspace}`);
  for (const [permission, action] of Object.entries(copy.reportSummaryActions)) {
    if (grants[permission as keyof AIModuleGrants]) actions.push(action);
  }
  return actions.length ? actionList.format(actions) + '.' : undefined;
}

function moduleDescription(grants: AIConsentProps['grants'], status: string, module: keyof typeof moduleActions) {
  const options = Object.entries(moduleActions[module]) as Array<[keyof AIModuleGrants, string]>;
  const available = options.filter(([permission]) => grants[permission]);
  const isAssigned = (permission: keyof AIModuleGrants) =>
    grants[permission] === 'assigned_job' || grants[permission] === 'assigned' || grants[permission] === 'own_assigned';
  const workspace = available.filter(([permission]) => !isAssigned(permission)).map(([, label]) => label);
  const assigned = available.filter(([permission]) => isAssigned(permission)).map(([, label]) => label);
  if (!workspace.length && !assigned.length) return status;
  const summary = actionList.format([status, ...workspace]) + '.';
  const assignedScope = module === 'workorders.read' ? copy.assignedWorkOrderDetails
    : module === 'calendar.read' ? copy.assignedCalendarDetails : copy.assignedEstimateDrafts;
  return assigned.length ? `${summary} ${assignedScope}, ${actionList.format(assigned)}.` : summary;
}

// A fresh authorization always requires a fresh decision.
export function AIConsent(props: AIConsentProps) {
  return (
    <ConsentReview
      key={JSON.stringify([props.requestId, props.workspaceId, props.account, props.application])}
      {...props}
    />
  );
}

function ConsentReview({
  workspaceName,
  account,
  role,
  application,
  grants,
  pending,
  onDecision,
}: AIConsentProps) {
  const [confirmed, setConfirmed] = useState(false);
  const warning = useId();
  const local = application === 'codex';
  const blocked = pending || !grants['leads.read'] || (local && !confirmed);
  return (
    <section className="grid w-full max-w-lg gap-5 rounded-2xl border border-line bg-paper p-5 text-ink sm:p-7">
      <header className="grid gap-1 wrap-anywhere">
        <p className="m-0 text-sm font-semibold text-muted">{copy.apps[application]}</p>
        <h1 className="m-0 text-2xl font-semibold">{copy.heading}</h1>
        <p className="m-0 mt-2 text-sm font-semibold">
          {workspaceName} · {role}
        </p>
        <p className="m-0 text-sm text-muted">{account}</p>
      </header>
      {grants['leads.read'] ? (
        <ul role="list" className="m-0 list-none space-y-2 p-0 text-sm leading-5">
          <li>
            <details className="rounded-lg border border-line px-3">
              <summary className="min-h-11 cursor-pointer rounded-lg py-3 focus-visible:focus-ring"><strong>{copy.leads}:</strong></summary>
              <p className="mb-3 mt-0">{leadDescription(grants)}</p>
            </details>
          </li>
          {readAccess.map(([permission, label, workspaceDescription, assignedDescription]) => {
            if (permission === 'calendar.read' && !grants['jobs.read'])
              return null;
            const scope = grants[permission];
            let description: string | undefined;
            if (scope === 'workspace' || scope === 'enabled') {
              description = permission === 'customers.read'
                ? customerDescription(grants, workspaceDescription)
                : workspaceDescription;
            } else if (scope === 'assigned' || scope === 'assigned_job' || scope === 'own_assigned') {
              description = assignedDescription;
            }
            if (permission === 'reports.read') description = reportDescription(grants, description);
            if (permission === 'home.access') {
              const actions = [];
              if (description && grants['jobs.read']) actions.push(description);
              if (grants['home.intake.detail'] && grants['intake.read']) actions.push(copy.homeIntakeAction);
              if (grants['home.jobs.summary']) actions.push(copy.homeJobSummaryAction);
              if (grants['home.activity.detail']) actions.push(copy.homeRecentActivityAction);
              description = actions.length > 1 ? actionList.format(actions) + '.' : actions[0];
            }
            if (description && Object.hasOwn(moduleActions, permission))
              description = moduleDescription(grants, description, permission as keyof typeof moduleActions);
            const moduleLabel = permission === 'settings.business.read' && grants['settings.defaults.detail']
              ? copy.operationalSettingsAccess : label;
            return description && (
              <li key={permission}>
                <details className="rounded-lg border border-line px-3">
                  <summary className="min-h-11 cursor-pointer rounded-lg py-3 focus-visible:focus-ring"><strong>{moduleLabel}:</strong></summary>
                  <p className="mb-3 mt-0">{description}</p>
                </details>
              </li>
            );
          })}
        </ul>
      ) : (
        <p role="alert" className="m-0 text-sm text-error">
          {copy.denied}
        </p>
      )}
      {grants['leads.read'] && (grants['jobs.create'] || grants['jobs.assign'] || grants['jobs.status.update'] ||
        grants['jobs.complete'] || grants['jobs.schedule.update'] || grants['calendar.field.schedule'] ||
        grants['workorders.assign'] || grants['workorders.issue'] || grants['workorders.progress'] ||
        grants['workorders.complete']) && <p className="m-0 text-sm leading-6 text-muted">{copy.fieldNotice}</p>}
      <p className="m-0 text-sm leading-6 text-muted">{copy.notice}</p>
      {local && (
        <div className="grid gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
          <p id={warning} className="m-0">
            {copy.warning}
          </p>
          <label className="flex cursor-pointer items-start gap-3 font-semibold">
            <input
              type="checkbox"
              required
              aria-describedby={warning}
              checked={confirmed}
              disabled={pending || !grants['leads.read']}
              className="mt-1 size-5 shrink-0 accent-primary focus-visible:focus-ring"
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            {copy.confirm}
          </label>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          disabled={pending}
          className="min-h-11 cursor-pointer rounded-lg border border-line bg-paper px-4 text-sm font-semibold text-primary focus-visible:focus-ring disabled:opacity-50"
          onClick={() => onDecision({ accept: false })}
        >
          {copy.cancel}
        </button>
        <SeafoamButton
          size={14}
          disabled={blocked}
          label={pending ? copy.busy : copy.connect}
          onClick={() => onDecision(local ? { accept: true, confirmedLocalCodex: true } : { accept: true })}
        />
      </div>
    </section>
  );
}
