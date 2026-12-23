import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { AIConsent, type AIConsentProps } from './ai-consent';
import { aiConsentData as copy } from './ai-consent.data';

const render = (
  application: AIConsentProps['application'],
  grants: AIConsentProps['grants'] = { 'leads.read': 'assigned' },
) =>
  renderToStaticMarkup(
    createElement(AIConsent, {
      requestId: 'test',
      workspaceId: 'workspace',
      account: 'alex@example.test',
      workspaceName: 'Lakeview',
      role: 'Field',
      application,
      grants,
      onDecision: () => {},
    }),
  );
it.each(['codex', 'claude', 'chatgpt'] as const)('uses the shared consent title for %s', (application) => {
  const html = render(application);
  expect(html).toMatch(/<h1[^>]*>Connect to SalesMora<\/h1>/);
  expect(html).toContain(`>${copy.apps[application]}</p>`);
});

it('requires a separate local app decision and describes the actual grants', () => {
  const html = render('codex');
  expect(html).toContain(copy.warning);
  expect(html).toContain(copy.assigned);
  expect(html).not.toContain(copy.exportLead);
  expect(html).toMatch(/<button[^>]* disabled=[^>]*>Connect/);
});
it.each(['chatgpt', 'claude'] as const)('keeps %s consent to one action', (application) => {
  const html = render(application);
  expect(html).not.toContain('checkbox');
  expect(html).not.toContain(' disabled=');
  expect(html).toContain('15 minutes');
});

it('groups only granted capabilities into one bullet per module', () => {
  const html = render('claude', {
    'leads.read': 'workspace',
    'leads.create': 'enabled',
    'leads.update': 'assigned',
    'leads.export': 'assigned',
    'customers.read': 'workspace',
  });
  expect(html.match(/<li>/g)).toHaveLength(2);
  expect(html).toContain('<strong>Leads:</strong></summary>');
  expect(html).toContain('For workspace leads, search and review.');
  expect(html).toContain('For leads assigned to you, edit details. Add leads. Open CSV export in SalesMora for leads assigned to you.');
  expect(html).not.toContain(copy.actions['leads.archive']);
  expect(html).toContain('<strong>Customers:</strong></summary>');
});

it('starts each granted feature collapsed with its permission details available', () => {
  const html = render('claude', { 'leads.read': 'workspace', 'customers.read': 'workspace' });
  expect(html.match(/<details class=/g)).toHaveLength(2);
  expect(html).not.toMatch(/<details[^>]*\sopen(?:[=>\s])/);
  expect(html).toContain(copy.customerAction);
});

it('discloses Intake Review only with the applicable grant', () => {
  expect(render('claude')).not.toContain(`>${copy.intakeAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'assigned', 'intake.read': 'workspace' })).toContain(copy.intakeAction);
  expect(render('claude', { 'intake.read': 'workspace' })).not.toContain(`>${copy.intakeAccess}:</strong>`);
});

it('discloses Customer lookup only with directory access and Leads eligibility', () => {
  expect(render('claude', { 'leads.read': 'assigned', 'customers.related.read': 'related_assigned' })).not.toContain(`>${copy.customerAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'workspace', 'customers.read': 'workspace' })).toContain(copy.customerAction);
  expect(render('claude', { 'customers.read': 'workspace' })).not.toContain(`>${copy.customerAccess}:</strong>`);
});

it('discloses each granted Customers action and the email change safeguard in one bullet', () => {
  const html = render('claude', {
    'leads.read': 'workspace', 'customers.read': 'workspace', 'customers.detail': 'workspace',
    'customers.create': 'enabled', 'customers.update': 'workspace', 'customers.export': 'workspace',
  });
  expect(html.split(`>${copy.customerAccess}:</strong>`)).toHaveLength(2);
  for (const [permission, description] of Object.entries(copy.customerActions)) {
    if (permission === 'customers.archive') expect(html).not.toContain(description);
    else expect(html).toContain(description);
  }
  expect(html).toContain(copy.customerEmailChange);
  expect(render('claude', { 'leads.read': 'workspace', 'customers.read': 'workspace' })).not.toContain(copy.customerEmailChange);
});

it('discloses the actual Estimates scope', () => {
  expect(render('claude')).not.toContain(`>${copy.estimateAccess}:</strong>`);
  const assigned = render('claude', { 'leads.read': 'assigned', 'estimates.read': 'assigned_job' });
  expect(assigned).toContain(copy.assignedEstimateAction);
  expect(assigned).not.toContain(`<span>${copy.estimateAction}</span>`);
  expect(render('claude', { 'leads.read': 'workspace', 'estimates.read': 'workspace' })).toContain(copy.estimateAction);
});

it('discloses only granted estimate draft actions and their assigned-job scope', () => {
  const html = render('claude', {
    'leads.read': 'workspace', 'estimates.read': 'workspace',
    'estimates.draft.detail': 'workspace', 'estimates.update': 'assigned_job',
  });
  expect(html.split(`>${copy.estimateAccess}:</strong>`)).toHaveLength(2);
  expect(html).toContain(copy.estimateDraftActions['estimates.draft.detail']);
  expect(html).toContain(`${copy.assignedEstimateDrafts}, ${copy.estimateDraftActions['estimates.update']}`);
  expect(html).not.toContain(copy.estimateDraftActions['estimates.create']);
  expect(html).not.toContain(copy.estimateDraftActions['estimates.revision.draft']);
  const revision = render('claude', {
    'leads.read': 'workspace', 'estimates.read': 'workspace', 'estimates.revision.draft': 'assigned_job',
  });
  expect(revision).toContain(`${copy.assignedEstimateDrafts}, ${copy.estimateDraftActions['estimates.revision.draft']}`);
  expect(revision).not.toContain(copy.estimateDraftActions['estimates.create']);
  expect(revision).not.toContain(copy.estimateDraftActions['estimates.revision.detail']);
  expect(revision).not.toContain(copy.estimateDraftActions['estimates.revision.update']);
  const revisionEdit = render('claude', {
    'leads.read': 'workspace', 'estimates.read': 'workspace', 'estimates.revision.update': 'assigned_job',
  });
  expect(revisionEdit).toContain(`${copy.assignedEstimateDrafts}, ${copy.estimateDraftActions['estimates.revision.update']}`);
  expect(revisionEdit).not.toContain(copy.estimateDraftActions['estimates.revision.detail']);
});

it('discloses issued Invoice lookup only with the workspace grant', () => {
  expect(render('claude')).not.toContain(`>${copy.invoiceAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'workspace', 'invoices.read': 'workspace' })).toContain(copy.invoiceAction);
  expect(render('claude', { 'invoices.read': 'workspace' })).not.toContain(`>${copy.invoiceAccess}:</strong>`);
});

it('shows invoice and work order draft consent only for granted actions', () => {
  const html = render('claude', {
    'leads.read': 'workspace', 'invoices.read': 'workspace', 'invoices.draft.detail': 'workspace',
    'workorders.read': 'workspace', 'workorders.create': 'enabled', 'workorders.update': 'workspace',
  });
  expect(html).toContain(copy.invoiceDraftActions['invoices.draft.detail']);
  expect(html).not.toContain(copy.invoiceDraftActions['invoices.update']);
  expect(html).toContain(copy.workOrderDraftActions['workorders.create']);
  expect(html).toContain(copy.workOrderDraftActions['workorders.update']);
  expect(html).not.toContain(copy.workOrderDraftActions['workorders.draft.detail']);
});

it('reflects assigned Job detail and separates Materials reads from management', () => {
  const html = render('claude', {
    'leads.read': 'assigned', 'jobs.read': 'workspace', 'jobs.detail': 'assigned',
    'materials.read': 'enabled', 'materials.detail': 'enabled',
  });
  expect(html).toContain(`${copy.assignedEstimateDrafts}, ${copy.jobManagementActions['jobs.detail']}`);
  expect(html).not.toContain(copy.jobManagementActions['jobs.update']);
  expect(html).toContain(copy.materialManagementActions['materials.detail']);
  expect(html).not.toContain(copy.materialManagementActions['materials.manage']);
});

it('discloses the actual Jobs scope for eligible members', () => {
  expect(render('claude')).not.toContain(`>${copy.jobAccess}:</strong>`);
  expect(render('claude', { 'jobs.read': 'workspace' })).not.toContain(`>${copy.jobAccess}:</strong>`);
  const assigned = render('claude', { 'leads.read': 'assigned', 'jobs.read': 'assigned' });
  expect(assigned).toContain(copy.assignedJobAction);
  expect(assigned).not.toContain(copy.jobAction);
  expect(render('claude', { 'leads.read': 'workspace', 'jobs.read': 'workspace' })).toContain(copy.jobAction);
});

it('discloses the personal Calendar lookup for both Calendar scopes when Jobs is available', () => {
  const grants = { 'leads.read': 'workspace', 'jobs.read': 'workspace' } as const;
  expect(render('claude', grants)).not.toContain(`>${copy.calendarAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'workspace', 'calendar.read': 'workspace' })).not.toContain(`>${copy.calendarAccess}:</strong>`);
  expect(render('claude', { ...grants, 'calendar.read': 'workspace' })).toContain(copy.calendarAction);
  expect(render('claude', { 'leads.read': 'assigned', 'jobs.read': 'assigned', 'calendar.read': 'own_assigned' })).toContain(copy.calendarAction);
});

it('discloses Work Orders based on the signed read scope', () => {
  expect(render('claude')).not.toContain(`>${copy.workOrderAccess}:</strong>`);
  expect(render('claude', { 'workorders.read': 'workspace' })).not.toContain(`>${copy.workOrderAccess}:</strong>`);
  const assigned = render('claude', { 'leads.read': 'assigned', 'workorders.read': 'assigned_job' });
  expect(assigned).toContain(copy.assignedWorkOrderAction);
  expect(assigned).not.toContain(copy.workOrderAction);
  expect(assigned).not.toContain(copy.workOrderDraftActions['workorders.operational.detail']);
  const operational = render('claude', {
    'leads.read': 'assigned', 'workorders.read': 'assigned_job', 'workorders.operational.detail': 'assigned_job',
  });
  expect(operational).toContain(`${copy.assignedWorkOrderDetails}, ${copy.workOrderDraftActions['workorders.operational.detail']}`);
  expect(render('claude', { 'leads.read': 'workspace', 'workorders.read': 'workspace' })).toContain(copy.workOrderAction);
});

it('discloses that accepted field changes can notify staff', () => {
  const grants = { 'leads.read': 'workspace', 'jobs.read': 'workspace', 'calendar.read': 'workspace' } as const;
  expect(render('claude', grants)).not.toContain(copy.fieldNotice);
  const enabled = render('claude', { ...grants, 'jobs.create': 'workspace',
    'calendar.field.detail': 'workspace', 'calendar.field.schedule': 'workspace' });
  expect(enabled).toContain(copy.fieldNotice);
  expect(enabled).toContain(copy.jobManagementActions['jobs.create']);
  expect(enabled).toContain(copy.calendarVisitActions['calendar.field.schedule']);
});

it('discloses the expanded document capabilities only for the accepted grants', () => {
  const baseline = { 'leads.read': 'workspace', 'estimates.read': 'workspace', 'invoices.read': 'workspace' } as const;
  const html = render('claude', { ...baseline, 'estimates.search': 'workspace', 'estimates.history': 'workspace',
    'estimates.archive': 'workspace', 'invoices.issued.detail': 'workspace', 'invoices.conversion.handoff': 'workspace' });
  const actions = [
    copy.estimateDraftActions['estimates.search'], copy.estimateDraftActions['estimates.history'],
    copy.estimateDraftActions['estimates.archive'], copy.invoiceDraftActions['invoices.issued.detail'],
    copy.invoiceDraftActions['invoices.conversion.handoff'],
  ];
  const legacy = render('claude', baseline);
  for (const action of actions) {
    expect(html).toContain(action);
    expect(legacy).not.toContain(action);
  }
});

it('discloses exact SKU lookup only with Materials access and Leads eligibility', () => {
  expect(render('claude')).not.toContain(`>${copy.materialAccess}:</strong>`);
  expect(render('claude', { 'materials.read': 'enabled' })).not.toContain(`>${copy.materialAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'assigned', 'materials.read': 'enabled' })).toContain(copy.materialAction);
});

it('discloses the paused list only with Workflows access and Leads eligibility', () => {
  expect(render('claude')).not.toContain(`>${copy.workflowAccess}:</strong>`);
  expect(render('claude', { 'workflows.read': 'enabled' })).not.toContain(`>${copy.workflowAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'workspace', 'workflows.read': 'enabled' })).toContain(copy.workflowAction);
});

it('discloses the approved Leads report scope when both grants are present', () => {
  expect(render('claude', { 'leads.read': 'workspace' })).not.toContain(`>${copy.reportAccess}:</strong>`);
  expect(render('claude', { 'reports.read': 'workspace' })).not.toContain(`>${copy.reportAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'workspace', 'reports.read': 'workspace' })).toContain(copy.reportAction);
  expect(render('claude', { 'leads.read': 'assigned', 'reports.read': 'assigned' })).toContain(copy.assignedReportAction);
});

it('discloses the website source list only with Lead Capture read and Leads eligibility', () => {
  expect(render('claude', { 'leads.read': 'workspace' })).not.toContain(`>${copy.leadCaptureAccess}:</strong>`);
  expect(render('claude', { 'leadCapture.read': 'workspace' })).not.toContain(`>${copy.leadCaptureAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'assigned', 'leadCapture.read': 'workspace' })).toContain(copy.leadCaptureAction);
});

it('discloses Slack status only with Integrations read and Leads eligibility', () => {
  expect(render('claude', { 'leads.read': 'workspace' })).not.toContain(`>${copy.integrationsAccess}:</strong>`);
  expect(render('claude', { 'integrations.read': 'enabled' })).not.toContain(`>${copy.integrationsAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'workspace', 'integrations.read': 'enabled' })).toContain(copy.integrationsAction);
});

it('discloses the assigned Home attention count only with Home and Jobs access', () => {
  const grants = { 'leads.read': 'assigned', 'home.access': 'assigned' } as const;
  expect(render('claude', grants)).not.toContain(`>${copy.homeAccess}:</strong>`);
  expect(render('claude', { ...grants, 'jobs.read': 'assigned' })).toContain(copy.assignedHomeAction);
});

it('discloses active services only with business-settings read and Leads eligibility', () => {
  expect(render('claude', { 'leads.read': 'workspace' })).not.toContain(`>${copy.serviceSettingsAccess}:</strong>`);
  expect(render('claude', { 'settings.business.read': 'enabled' })).not.toContain(`>${copy.serviceSettingsAccess}:</strong>`);
  expect(render('claude', { 'leads.read': 'workspace', 'settings.business.read': 'enabled' })).toContain(copy.serviceSettingsAction);
});

it('describes granted Services and unpublished website draft actions on their module bullets', () => {
  const html = render('claude', {
    'leads.read': 'workspace', 'settings.business.read': 'enabled', 'settings.services.detail': 'enabled',
    'settings.services.manage': 'enabled', 'leadCapture.read': 'workspace', 'leadCapture.draft.detail': 'workspace',
    'leadCapture.update': 'workspace',
  });
  for (const phrase of [
    copy.serviceManagementActions['settings.services.detail'], copy.serviceManagementActions['settings.services.manage'],
    copy.leadCaptureDraftActions['leadCapture.draft.detail'], copy.leadCaptureDraftActions['leadCapture.update'],
  ]) expect(html).toContain(phrase);
  expect(html).not.toContain(copy.leadCaptureDraftActions['leadCapture.create']);
});

it('adds Calendar date-range reads and only the granted Workflow actions', () => {
  const grants = {
    'leads.read': 'workspace', 'jobs.read': 'workspace', 'calendar.read': 'workspace',
    'calendar.visits.detail': 'enabled', 'workflows.read': 'enabled', 'workflows.detail': 'enabled',
  } as const;
  const html = render('claude', grants);
  expect(html).toContain(copy.calendarVisitActions['calendar.visits.detail']);
  expect(html).toContain(copy.workflowActions['workflows.detail']);
  expect(html).not.toContain(copy.workflowActions['workflows.pause']);
  expect(render('claude', { ...grants, 'workflows.pause': 'enabled' })).toContain(copy.workflowActions['workflows.pause']);
});

it('shows the extra Reports and Home actions only when the connection grants them', () => {
  const read = {
    'leads.read': 'assigned', 'leads.export': 'assigned', 'reports.read': 'assigned', 'intake.read': 'workspace',
    'reports.leads.intake.detail': 'enabled', 'home.intake.detail': 'enabled',
  } as const;
  const html = render('claude', read);
  expect(html).toContain(copy.filteredReportAction);
  expect(html).toContain(copy.homeIntakeAction);
  expect(html).not.toContain(copy.homeAction);
  expect(html).not.toContain(copy.reportExportAction);
  expect(render('claude', { ...read, 'reports.leads.export': 'assigned' })).toContain(`${copy.reportExportAction} for ${copy.assigned}`);
});

it('describes saved provider setup status only when separately granted', () => {
  const grants = { 'leads.read': 'workspace', 'integrations.read': 'enabled' } as const;
  expect(render('claude', grants)).toContain(copy.integrationsAction);
  expect(render('claude', grants)).not.toContain(copy.integrationSetupActions['integrations.setup.detail']);
  expect(render('claude', { ...grants, 'integrations.setup.detail': 'enabled' })).toContain(copy.integrationSetupActions['integrations.setup.detail']);
});

it('discloses permanent Intake Review dismissal only for reviewed dismiss access', () => {
  const grants = { 'leads.read': 'workspace', 'intake.read': 'workspace' } as const;
  const action = copy.intakeDismissalActions['intake.dismiss'];
  expect(render('claude', grants)).not.toContain(action);
  expect(render('claude', { ...grants, 'intake.dismiss': 'workspace' })).toContain(action);
});

it('discloses Batch 4 capabilities only on their granted modules', () => {
  const legacy = {
    'leads.read': 'workspace', 'leadCapture.read': 'workspace', 'materials.read': 'enabled',
    'settings.business.read': 'enabled', 'integrations.read': 'enabled', 'workflows.read': 'enabled',
  } as const;
  const expanded = {
    ...legacy, 'workflows.configuration': 'enabled', 'leadCapture.revision.draft': 'enabled',
    'materials.price.detail': 'enabled', 'integrations.providers.detail': 'enabled', 'settings.defaults.detail': 'enabled',
    'reports.operations.scope': 'workspace', 'reports.invoices.summary': 'enabled', 'home.activity.detail': 'workspace',
  } as const;
  for (const action of [
    copy.workflowActions['workflows.configuration'], copy.leadCaptureDraftActions['leadCapture.revision.draft'],
    copy.materialManagementActions['materials.price.detail'], copy.integrationSetupActions['integrations.providers.detail'],
    copy.serviceManagementActions['settings.defaults.detail'], copy.reportSummaryActions['reports.invoices.summary'],
    copy.homeRecentActivityAction,
  ]) {
    expect(render('claude', legacy)).not.toContain(action);
    expect(render('claude', expanded)).toContain(action);
  }
  expect(render('claude', expanded)).not.toContain(copy.reportSummaryActions['reports.summary.export']);
});
