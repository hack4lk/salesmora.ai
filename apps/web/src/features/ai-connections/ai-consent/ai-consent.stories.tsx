import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { SeafoamButton } from '@salesmora/ui';
import { AIConsent, type AIConsentProps } from './ai-consent';
import { aiConsentData as copy } from './ai-consent.data';

// Simulate the handoff to the requesting app without contacting an OAuth client.
function StoryHost(props: AIConsentProps) {
  const [result, setResult] = useState<'approved' | 'canceled'>();
  if (!result) {
    return (
      <AIConsent
        {...props}
        onDecision={(decision) => {
          props.onDecision(decision);
          setResult(decision.accept ? 'approved' : 'canceled');
        }}
      />
    );
  }

  return (
    <section className="grid w-full max-w-lg gap-4 rounded-2xl border border-line bg-paper p-5 text-ink sm:p-7">
      <p className="m-0 text-sm font-semibold text-muted">
        Storybook preview · {copy.apps[props.application]}
      </p>
      <div role="status" className="grid gap-2">
        <h1 className="m-0 text-2xl font-semibold">
          {result === 'approved' ? 'Consent approved' : 'Connection canceled'}
        </h1>
        <p className="m-0 text-sm leading-6 text-muted">
          {result === 'approved'
            ? `In SalesMora, you’d return to ${copy.apps[props.application]} to finish connecting. This preview didn’t connect an account.`
            : 'No access was granted.'}
        </p>
      </div>
      <SeafoamButton
        className="justify-self-start"
        label="Try again"
        size={14}
        onClick={() => setResult(undefined)}
      />
    </section>
  );
}

const meta = {
  title: 'AI Connections/Consent',
  component: AIConsent,
  render: (args) => (
    <StoryHost
      key={JSON.stringify([args.requestId, args.workspaceId, args.account, args.application])}
      {...args}
    />
  ),
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <main className="grid min-h-screen place-items-center bg-canvas p-4">
        <Story />
      </main>
    ),
  ],
  args: {
    requestId: 'fixture',
    workspaceId: 'workspace',
    workspaceName: 'Lakeview Services',
    account: 'alex@example.test',
    role: 'Field',
    application: 'codex',
    grants: { 'leads.read': 'assigned', 'leads.update': 'assigned', 'leads.stage.update': 'assigned' },
    onDecision: fn(),
  },
} satisfies Meta<typeof AIConsent>;
export default meta;
type Story = StoryObj<typeof meta>;

async function expandFeature(canvasElement: HTMLElement, label: string) {
  await userEvent.click(within(canvasElement).getByText(`${label}:`, { selector: 'strong' }));
}

export const Codex: Story = {};
export const CodexConfirmation: Story = {
  play: async ({ canvasElement, args }) => {
    const c = within(canvasElement);
    const connect = c.getByRole('button', { name: copy.connect });
    const checkbox = c.getByRole('checkbox', { name: copy.confirm });
    await expect(connect).toBeDisabled();
    await expect(checkbox).toHaveAccessibleDescription(copy.warning);
    await userEvent.click(checkbox);
    await expect(connect).toBeEnabled();
    await userEvent.click(connect);
    await expect(args.onDecision).toHaveBeenCalledWith({ accept: true, confirmedLocalCodex: true });
    await expect(c.getByRole('status')).toHaveTextContent('Consent approved');
    await expect(c.queryByRole('button', { name: copy.connect })).not.toBeInTheDocument();
    await userEvent.click(c.getByRole('button', { name: 'Try again' }));
    await expect(c.getByRole('checkbox')).not.toBeChecked();
    await expect(c.getByRole('button', { name: copy.connect })).toBeDisabled();
    await userEvent.click(c.getByRole('button', { name: copy.cancel }));
    await expect(args.onDecision).toHaveBeenLastCalledWith({ accept: false });
    await expect(c.getByRole('status')).toHaveTextContent('Connection canceled');
    await userEvent.click(c.getByRole('button', { name: 'Try again' }));
  },
};
export const Claude: Story = {
  args: {
    application: 'claude',
    role: 'Owner',
    grants: {
      'leads.read': 'workspace',
      'leads.update': 'workspace',
      'leads.stage.update': 'workspace',
      'leads.create': 'enabled',
      'leads.assign': 'workspace',
      'leads.archive': 'workspace',
      'leads.export': 'workspace',
      'intake.read': 'workspace',
      'customers.read': 'workspace',
      'customers.detail': 'workspace',
      'customers.create': 'enabled',
      'customers.update': 'workspace',
      'customers.archive': 'workspace',
      'customers.export': 'workspace',
      'estimates.read': 'workspace',
      'invoices.read': 'workspace',
      'jobs.read': 'workspace',
      'calendar.read': 'workspace',
      'workorders.read': 'workspace',
      'materials.read': 'enabled',
      'workflows.read': 'enabled',
      'reports.read': 'workspace',
      'leadCapture.read': 'workspace',
      'integrations.read': 'enabled',
      'home.access': 'workspace',
      'settings.business.read': 'enabled',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const modules = within(canvas.getByRole('list'));
    await expect(modules.getAllByRole('listitem')).toHaveLength(15);
    await expect(modules.getByText(`${copy.leads}:`, { selector: 'strong' })).toBeVisible();
    const leads = modules.getByText(`${copy.leads}:`, { selector: 'strong' }).closest('details');
    const customers = modules.getByText(`${copy.customerAccess}:`, { selector: 'strong' }).closest('details');
    await expect(leads).not.toHaveAttribute('open');
    await expect(customers).not.toHaveAttribute('open');
    await expandFeature(canvasElement, copy.leads);
    await expandFeature(canvasElement, copy.customerAccess);
    await expect(leads).toHaveAttribute('open');
    await expect(customers).toHaveAttribute('open');
    await expandFeature(canvasElement, copy.leads);
    await expect(leads).not.toHaveAttribute('open');
    await expect(customers).toHaveAttribute('open');
  },
};
export const ChatGPT: Story = { args: { application: 'chatgpt' } };
export const IntakeReview: Story = {
  args: {
    application: 'claude',
    role: 'Office',
    grants: { 'leads.read': 'workspace', 'intake.read': 'workspace' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.intakeAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.intakeAccess);
    await expect(canvas.getByText(copy.intakeAction)).toBeVisible();
  },
};
export const Customers: Story = {
  args: {
    application: 'claude',
    role: 'Office',
    grants: {
      'leads.read': 'workspace', 'customers.read': 'workspace', 'customers.detail': 'workspace',
      'customers.create': 'enabled', 'customers.update': 'workspace',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.customerAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.customerAccess);
    await expect(canvas.getByText(new RegExp(copy.customerActions['customers.detail']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.customerActions['customers.update']))).toBeVisible();
    await expect(canvas.queryByText(new RegExp(copy.customerActions['customers.export']))).not.toBeInTheDocument();
  },
};
export const AssignedJobEstimates: Story = {
  args: {
    application: 'claude',
    role: 'Field',
    grants: {
      'leads.read': 'assigned', 'estimates.read': 'assigned_job', 'estimates.draft.detail': 'assigned_job',
      'estimates.create': 'assigned_job', 'estimates.update': 'assigned_job',
      'estimates.revision.draft': 'assigned_job',
      'estimates.revision.detail': 'assigned_job', 'estimates.revision.update': 'assigned_job',
      'estimates.search': 'assigned_job', 'estimates.history': 'assigned_job',
      'estimates.action.handoff': 'assigned_job',
      'estimates.changeOrders.detail': 'assigned_job',
      'estimates.changeOrders.create': 'assigned_job',
      'estimates.changeOrders.update': 'assigned_job',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.estimateAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.estimateAccess);
    await expect(canvas.getByText(new RegExp(copy.assignedEstimateAction))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.update']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.revision.draft']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.revision.detail']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.revision.update']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.history']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.action.handoff']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.changeOrders.detail']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.changeOrders.create']))).toBeVisible();
  },
};
export const Invoices: Story = {
  args: {
    application: 'claude',
    role: 'Owner',
    grants: {
      'leads.read': 'workspace', 'invoices.read': 'workspace', 'invoices.draft.detail': 'workspace',
      'invoices.create': 'workspace', 'invoices.update': 'workspace',
      'invoices.issued.detail': 'workspace', 'invoices.conversion.handoff': 'workspace',
      'invoices.action.handoff': 'workspace',
      'invoices.changeOrders.detail': 'workspace',
      'customers.read': 'workspace', 'estimates.read': 'workspace', 'estimates.archive': 'workspace',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.invoiceAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.invoiceAccess);
    await expandFeature(canvasElement, copy.estimateAccess);
    await expect(canvas.getByText(new RegExp(copy.invoiceDraftActions['invoices.update']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.invoiceDraftActions['invoices.conversion.handoff']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.invoiceDraftActions['invoices.action.handoff']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.invoiceDraftActions['invoices.changeOrders.detail']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.estimateDraftActions['estimates.archive']))).toBeVisible();
  },
};
export const AssignedJobs: Story = {
  args: {
    application: 'claude',
    role: 'Field',
    grants: { 'leads.read': 'assigned', 'jobs.read': 'assigned', 'jobs.detail': 'assigned' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.jobAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.jobAccess);
    await expect(canvas.getByText(new RegExp(copy.jobManagementActions['jobs.detail']))).toBeVisible();
  },
};
export const PersonalCalendar: Story = {
  args: {
    application: 'claude',
    role: 'Field',
    grants: {
      'leads.read': 'assigned', 'jobs.read': 'assigned', 'calendar.read': 'own_assigned',
      'calendar.field.detail': 'own_assigned', 'calendar.field.schedule': 'own_assigned',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.calendarAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.calendarAccess);
    await expect(canvas.getByText(new RegExp(copy.calendarAction))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.calendarVisitActions['calendar.field.schedule']))).toBeVisible();
  },
};
export const AssignedWorkOrders: Story = {
  args: {
    application: 'claude',
    role: 'Field',
    grants: { 'leads.read': 'assigned', 'workorders.read': 'assigned_job', 'workorders.operational.detail': 'assigned_job' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.workOrderAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.workOrderAccess);
    await expect(canvas.getByText(new RegExp(copy.assignedWorkOrderAction))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.workOrderDraftActions['workorders.operational.detail']))).toBeVisible();
  },
};
export const WorkOrderDrafts: Story = {
  args: {
    application: 'claude',
    role: 'Office',
    grants: {
      'leads.read': 'workspace', 'workorders.read': 'workspace', 'workorders.draft.detail': 'workspace',
      'workorders.create': 'enabled', 'workorders.update': 'workspace',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.workOrderAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.workOrderAccess);
    await expect(canvas.getByText(new RegExp(copy.workOrderDraftActions['workorders.create']))).toBeVisible();
  },
};
export const MaterialsLookup: Story = {
  args: {
    application: 'claude',
    role: 'Field',
    grants: { 'leads.read': 'assigned', 'materials.read': 'enabled' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.materialAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.materialAccess);
    await expect(canvas.getByText(copy.materialAction)).toBeVisible();
  },
};
export const PausedWorkflows: Story = {
  args: {
    application: 'claude',
    role: 'Office',
    grants: { 'leads.read': 'workspace', 'workflows.read': 'enabled' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.workflowAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.workflowAccess);
    await expect(canvas.getByText(copy.workflowAction)).toBeVisible();
  },
};
export const AssignedLeadReport: Story = {
  args: {
    application: 'claude',
    role: 'Field',
    grants: { 'leads.read': 'assigned', 'reports.read': 'assigned' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.reportAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.reportAccess);
    await expect(canvas.getByText(copy.assignedReportAction)).toBeVisible();
  },
};
export const WebsiteCaptureSources: Story = {
  args: {
    application: 'claude',
    role: 'Field',
    grants: { 'leads.read': 'assigned', 'leadCapture.read': 'workspace' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.leadCaptureAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.leadCaptureAccess);
    await expect(canvas.getByText(copy.leadCaptureAction)).toBeVisible();
  },
};
export const SlackStatus: Story = {
  args: {
    application: 'claude', role: 'Admin', grants: { 'leads.read': 'workspace', 'integrations.read': 'enabled' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.integrationsAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.integrationsAccess);
    await expect(canvas.getByText(copy.integrationsAction)).toBeVisible();
  },
};
export const AssignedHomeJobs: Story = {
  args: { application: 'claude', role: 'Field', grants: { 'leads.read': 'assigned', 'jobs.read': 'assigned', 'home.access': 'assigned' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.homeAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.homeAccess);
    await expect(canvas.getByText(copy.assignedHomeAction)).toBeVisible();
  },
};
export const ActiveServices: Story = {
  args: { application: 'claude', role: 'Admin', grants: { 'leads.read': 'workspace', 'settings.business.read': 'enabled' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(`${copy.serviceSettingsAccess}:`, { selector: 'strong' })).toBeVisible();
    await expandFeature(canvasElement, copy.serviceSettingsAccess);
    await expect(canvas.getByText(copy.serviceSettingsAction)).toBeVisible();
  },
};
export const NoLeadAccess: Story = { args: { grants: { 'leads.read': undefined } } };

export const ServicesAndWebsiteDraftManagement: Story = {
  args: {
    application: 'claude',
    role: 'Owner',
    grants: {
      'leads.read': 'workspace', 'settings.business.read': 'enabled', 'settings.services.detail': 'enabled',
      'settings.services.manage': 'enabled', 'leadCapture.read': 'workspace', 'leadCapture.draft.detail': 'workspace',
      'leadCapture.create': 'enabled', 'leadCapture.update': 'workspace',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expandFeature(canvasElement, copy.serviceSettingsAccess);
    await expandFeature(canvasElement, copy.leadCaptureAccess);
    await expect(canvas.getByText(new RegExp(copy.serviceManagementActions['settings.services.manage']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.leadCaptureDraftActions['leadCapture.update']))).toBeVisible();
  },
};

export const CalendarAndWorkflowManagement: Story = {
  args: {
    application: 'claude',
    role: 'Owner',
    grants: {
      'leads.read': 'workspace', 'jobs.read': 'workspace', 'calendar.read': 'workspace',
      'calendar.visits.detail': 'enabled', 'workflows.read': 'enabled', 'workflows.detail': 'enabled', 'workflows.pause': 'enabled',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expandFeature(canvasElement, copy.calendarAccess);
    await expandFeature(canvasElement, copy.workflowAccess);
    await expect(canvas.getByText(new RegExp(copy.calendarVisitActions['calendar.visits.detail']))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.workflowActions['workflows.pause']))).toBeVisible();
  },
};

export const ReportsAndHomeIntake: Story = {
  args: {
    application: 'claude',
    role: 'Owner',
    grants: {
      'leads.read': 'workspace', 'leads.export': 'workspace', 'reports.read': 'workspace',
      'reports.leads.intake.detail': 'enabled', 'reports.leads.export': 'workspace', 'intake.read': 'workspace',
      'jobs.read': 'workspace', 'home.access': 'workspace', 'home.intake.detail': 'enabled',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expandFeature(canvasElement, copy.reportAccess);
    await expandFeature(canvasElement, copy.homeAccess);
    await expect(canvas.getByText(new RegExp(copy.filteredReportAction))).toBeVisible();
    await expect(canvas.getByText(new RegExp(copy.homeIntakeAction))).toBeVisible();
  },
};

export const IntegrationSetupStatus: Story = {
  args: {
    application: 'claude',
    role: 'Owner',
    grants: { 'leads.read': 'workspace', 'integrations.read': 'enabled', 'integrations.setup.detail': 'enabled' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expandFeature(canvasElement, copy.integrationsAccess);
    await expect(canvas.getByText(new RegExp(copy.integrationSetupActions['integrations.setup.detail']))).toBeVisible();
  },
};

export const IntakeDismissal: Story = {
  args: {
    application: 'claude',
    role: 'Office',
    grants: { 'leads.read': 'workspace', 'intake.read': 'workspace', 'intake.dismiss': 'workspace' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expandFeature(canvasElement, copy.intakeAccess);
    await expect(canvas.getByText(new RegExp(copy.intakeDismissalActions['intake.dismiss']))).toBeVisible();
  },
};

export const AutomationReportingAndSettings: Story = {
  args: {
    application: 'chatgpt',
    role: 'Owner',
    grants: {
      'leads.read': 'workspace', 'workflows.read': 'enabled', 'workflows.configuration': 'enabled',
      'leadCapture.read': 'workspace', 'leadCapture.revision.draft': 'enabled',
      'reports.operations.scope': 'workspace', 'reports.jobs.summary': 'enabled',
      'home.activity.detail': 'workspace', 'materials.read': 'enabled', 'materials.price.detail': 'enabled',
      'integrations.read': 'enabled', 'integrations.providers.detail': 'enabled',
      'settings.business.read': 'enabled', 'settings.defaults.detail': 'enabled',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const [module, action] of [
      [copy.workflowAccess, copy.workflowActions['workflows.configuration']],
      [copy.leadCaptureAccess, copy.leadCaptureDraftActions['leadCapture.revision.draft']],
      [copy.reportAccess, copy.reportSummaryActions['reports.jobs.summary']],
      [copy.homeAccess, copy.homeRecentActivityAction],
      [copy.materialAccess, copy.materialManagementActions['materials.price.detail']],
      [copy.integrationsAccess, copy.integrationSetupActions['integrations.providers.detail']],
      [copy.operationalSettingsAccess, copy.serviceManagementActions['settings.defaults.detail']],
    ]) {
      await expandFeature(canvasElement, module);
      await expect(canvas.getByText(new RegExp(action))).toBeVisible();
    }
    await expect(canvas.queryByText(new RegExp(copy.reportSummaryActions['reports.summary.export']))).not.toBeInTheDocument();
  },
};
