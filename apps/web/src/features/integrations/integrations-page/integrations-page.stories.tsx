import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { ConfirmDialog } from '@salesmora/ui';
import { integrationCatalogData as catalogCopy, integrationDefinitions, type IntegrationId } from '../integration-catalog/integration-catalog.data';
import { integrationSetupDrawerData as drawerCopy, integrationSetupGuides } from '../integration-setup-drawer/integration-setup-drawer.data';
import { IntegrationsPage, type IntegrationsPageEntry, type IntegrationsPageProps } from './integrations-page';
import { integrationsPageData as copy } from './integrations-page.data';

const sampleDestinations: Partial<Record<IntegrationId, string>> = copy.stories.destinations;
const mailchimpDestination = { id: 'mailchimp-sample', label: copy.stories.destinations.mailchimp };
const slack = copy.stories.slackAuthorization;
type SlackChannel = (typeof slack.channels)[number];
const defaultIntegrations: IntegrationsPageEntry[] = [
  {
    id: 'mailchimp', status: 'enabled', hasConfiguration: true,
    account: { label: copy.stories.mailchimpAccount }, destinations: [mailchimpDestination],
    values: { destinationId: mailchimpDestination.id, trigger: 'first-job-created' },
  },
  { id: 'quickbooks', status: 'disabled' },
  { id: 'google-calendar', status: 'disconnected' },
  { id: 'slack', status: 'disconnected' },
  { id: 'square', status: 'disconnected', setupOnly: true },
  { id: 'constant-contact', status: 'disconnected', setupOnly: true },
];

function SlackAuthorizationPreview({ onComplete }: { onComplete: (channel?: SlackChannel) => void }) {
  const [channelId, setChannelId] = useState<string>('');
  const channel = slack.channels.find(option => option.id === channelId);
  return <ConfirmDialog open title={slack.title} description={slack.description} confirmLabel={slack.confirm} confirmDisabled={!channel}
    onClose={() => onComplete()} onConfirm={() => onComplete(channel)}>
    <label className="grid gap-1 text-sm font-semibold">
      {slack.channel}
      <select value={channelId} onChange={event => setChannelId(event.target.value)}
        className="min-h-11 rounded-xl border border-line bg-paper px-3 py-2 text-ink focus-visible:focus-ring">
        <option value="">{drawerCopy.choose}</option>
        {slack.channels.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
  </ConfirmDialog>;
}

function StoryHost(args: IntegrationsPageProps) {
  const [integrations, setIntegrations] = useState(args.integrations);
  const [authorizeSlack, setAuthorizeSlack] = useState<{ complete: (channel?: SlackChannel) => void }>();
  const { onAction } = args;
  return <>
    <IntegrationsPage {...args} integrations={integrations} onAction={onAction && (async (id, action) => {
      const result = await onAction(id, action);
      if (result === 'complete' && id === 'slack' && (action.type === 'connect' || action.type === 'reconnect')) {
        const channel = await new Promise<SlackChannel | undefined>(complete => setAuthorizeSlack({ complete }));
        if (!channel) return 'cancelled';
        setIntegrations(current => current.map(entry => entry.id === id ? {
          id, status: 'incomplete', account: { label: copy.stories.mailchimpAccount }, destinations: [channel], values: { destinationId: channel.id },
        } : entry));
        return 'complete';
      }
      if (result === 'complete') {
        setIntegrations(current => current.map(entry => {
          if (entry.id !== id) return entry;
          switch (action.type) {
            case 'connect':
            case 'connect-api-key':
            case 'reconnect': {
              const sample = sampleDestinations[id];
              return sample ? {
                ...entry, status: 'incomplete', account: { label: id === 'constant-contact' || id === 'square' ? integrationDefinitions[id].name : copy.stories.mailchimpAccount },
                destinations: [{ id: id + '-sample', label: sample }],
              } : entry;
            }
            case 'enable':
            case 'save':
              return { ...entry, status: entry.setupOnly ? 'setup-saved' : 'enabled', hasConfiguration: true, values: action.values };
            case 'disable':
              return { ...entry, status: 'disabled' };
            case 'disconnect':
              return { id, status: 'disconnected', setupOnly: entry.setupOnly };
            default:
              return entry;
          }
        }));
      }
      return result;
    })} />
    {authorizeSlack && <SlackAuthorizationPreview onComplete={channel => {
      authorizeSlack.complete(channel);
      setAuthorizeSlack(undefined);
    }} />}
  </>;
}

const meta = {
  title: 'Integrations/IntegrationsPage',
  component: IntegrationsPage,
  parameters: { layout: 'fullscreen', a11y: { test: 'error' } },
  decorators: [Story => <main className="mx-auto max-w-6xl p-4 sm:p-8"><Story /></main>],
  render: args => <StoryHost {...args} />,
  args: {
    integrations: defaultIntegrations, paid: true, canManage: true, billingHref: copy.stories.billingHref,
    onAction: fn<NonNullable<IntegrationsPageProps['onAction']>>(async () => 'complete'),
  },
} satisfies Meta<typeof IntegrationsPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const body = (element: HTMLElement) => within(element.ownerDocument.body);

function cardAction(id: IntegrationId, verb: keyof typeof catalogCopy.actions) {
  return { name: catalogCopy.actionLabel(catalogCopy.actions[verb], integrationDefinitions[id].name) };
}

export const Default: Story = {};

export const SquareUnavailable: Story = {
  args: { integrations: defaultIntegrations.map(entry => entry.id === 'square' ? { id: entry.id, status: 'unavailable' } : entry) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('square', 'details')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: 'Square' }));
    await expect(drawer.getByText(drawerCopy.squareUnavailable)).toBeVisible();
    await expect(drawer.queryByRole('button', { name: 'Connect Square' })).toBeNull();
  },
};

export const SquareSetup: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('square', 'setup')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: 'Square' }));
    await userEvent.click(drawer.getByRole('button', { name: 'Connect Square' }));
    const location = await drawer.findByRole('combobox', { name: 'Square location' });
    const values = { destinationId: 'square-sample' };
    await userEvent.selectOptions(location, values.destinationId);
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.test }));
    await expect(await drawer.findByText(drawerCopy.tested)).toBeVisible();
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.save }));
    await expect(await drawer.findByText(catalogCopy.statuses['setup-saved'])).toBeVisible();
    await expect(drawer.queryByRole('button', { name: drawerCopy.enable })).toBeNull();
    await expect(args.onAction).toHaveBeenNthCalledWith(2, 'square', { type: 'test', values });
    await expect(args.onAction).toHaveBeenNthCalledWith(3, 'square', { type: 'save', values });
  },
};

export const SquareCheckoutEnabled: Story = {
  args: { integrations: defaultIntegrations.map(entry => entry.id === 'square' ? {
    ...entry, status: 'enabled', setupOnly: true, squareCheckoutAvailable: true, hasConfiguration: true,
    account: { label: 'Square Sandbox' }, destinations: [{ id: 'square-sample', label: 'Main location' }],
    values: { destinationId: 'square-sample' },
  } : entry) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByRole('heading', { name: 'Square' }).closest('li')!;
    await expect(within(card).getByText(catalogCopy.statuses.enabled)).toBeVisible();
    await userEvent.click(within(card).getByRole('button', cardAction('square', 'manageSetup')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: 'Square' }));
    await expect(drawer.getByText(catalogCopy.statuses.enabled)).toBeVisible();
  },
};

export const ConstantContactSetup: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('constant-contact', 'setup')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: 'Constant Contact' }));
    await userEvent.click(drawer.getByRole('button', { name: 'Connect Constant Contact' }));
    const list = await drawer.findByRole('combobox', { name: 'Constant Contact list' });
    const destinationId = 'constant-contact-sample';
    await userEvent.selectOptions(list, destinationId);
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.test }));
    await expect(await drawer.findByText(drawerCopy.tested)).toBeVisible();
    const trigger = drawer.getByRole('combobox', { name: 'Add customers when' });
    await expect(within(trigger).getByRole('option', { name: 'When their first job is created' })).toBeVisible();
    await expect(within(trigger).getByRole('option', { name: 'When the customer record is created' })).toBeVisible();
    await userEvent.selectOptions(trigger, 'customer-created');
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.save }));
    await expect(await drawer.findByText(catalogCopy.statuses['setup-saved'])).toBeVisible();
    await expect(args.onAction).toHaveBeenNthCalledWith(2, 'constant-contact', { type: 'test', values: { destinationId } });
    await expect(args.onAction).toHaveBeenNthCalledWith(3, 'constant-contact', { type: 'save', values: { destinationId, trigger: 'customer-created' } });
  },
};

export const EnableConstantContactEnrollment: Story = {
  args: { integrations: defaultIntegrations.map(entry => entry.id === 'constant-contact' ? {
    id: entry.id, status: 'disabled', hasConfiguration: true, account: { label: 'Constant Contact' },
    destinations: [{ id: 'constant-contact-sample', label: 'Customer newsletter' }],
    values: { destinationId: 'constant-contact-sample', trigger: 'customer-created' },
  } : entry) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('constant-contact', 'enable')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: 'Constant Contact' }));
    const trigger = drawer.getByRole('combobox', { name: 'Add customers when' });
    await expect(trigger).toHaveValue('customer-created');
    await userEvent.selectOptions(trigger, 'first-job-created');
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.enable }));
    await expect(await drawer.findByText(catalogCopy.statuses.enabled)).toBeVisible();
    await expect(args.onAction).toHaveBeenCalledWith('constant-contact', {
      type: 'enable', values: { destinationId: 'constant-contact-sample', trigger: 'first-job-created' },
    });
  },
};

export const ConnectMailchimp: Story = {
  args: { integrations: defaultIntegrations.map(entry => entry.id === 'mailchimp' ? { id: entry.id, status: 'disconnected' } : entry) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('mailchimp', 'enable')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: 'Mailchimp' }));
    await userEvent.click(drawer.getByRole('button', { name: 'Connect Mailchimp' }));
    const audience = await drawer.findByRole('combobox', { name: 'Mailchimp audience' });
    await userEvent.selectOptions(audience, mailchimpDestination.id);
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.test }));
    await expect(await drawer.findByText(drawerCopy.tested)).toBeVisible();
    await expect(args.onAction).toHaveBeenNthCalledWith(2, 'mailchimp', {
      type: 'test', values: { destinationId: mailchimpDestination.id },
    });
    const trigger = drawer.getByRole('combobox', { name: 'Add customers when' });
    await expect(within(trigger).getByRole('option', { name: 'When their first job is created' })).toBeVisible();
    await userEvent.selectOptions(trigger, 'customer-created');
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.enable }));
    await expect(await drawer.findByText(catalogCopy.statuses.enabled)).toBeVisible();
    await expect(args.onAction).toHaveBeenNthCalledWith(3, 'mailchimp', {
      type: 'enable', values: { destinationId: mailchimpDestination.id, trigger: 'customer-created' },
    });
  },
};

export const EnableQuickBooks: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const page = body(canvasElement);
    const enable = canvas.getByRole('button', cardAction('quickbooks', 'enable'));
    enable.focus();
    await userEvent.keyboard('{Enter}');
    const drawer = within(await page.findByRole('dialog', { name: integrationDefinitions.quickbooks.name }));
    await expect(args.onAction).not.toHaveBeenCalled();
    await userEvent.click(drawer.getByRole('checkbox', { name: drawerCopy.quickbooksEligibility }));
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.enable }));
    await expect(args.onAction).toHaveBeenCalledOnce();
    await expect(args.onAction).toHaveBeenCalledWith('quickbooks', { type: 'enable', values: { invoiceImportConfirmed: true } });
    await expect(await drawer.findByText(catalogCopy.statuses.enabled)).toBeVisible();
    await userEvent.keyboard('{Escape}');
    const manage = canvas.getByRole('button', cardAction('quickbooks', 'manage'));
    await waitFor(() => expect(manage).toHaveFocus());
    await userEvent.click(manage);
    const reopened = within(await page.findByRole('dialog', { name: integrationDefinitions.quickbooks.name }));
    await expect(reopened.getByRole('checkbox', { name: drawerCopy.quickbooksEligibility })).toBeChecked();
  },
};

export const ConnectGoogleCalendar: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const page = body(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('google-calendar', 'enable')));
    const drawer = within(await page.findByRole('dialog', { name: integrationDefinitions['google-calendar'].name }));
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.connect(integrationSetupGuides['google-calendar'].account ?? '') }));
    const destination = await drawer.findByRole('combobox', { name: integrationSetupGuides['google-calendar'].destination });
    const option = within(destination).getByRole('option', { name: copy.stories.destinations['google-calendar'] });
    await userEvent.selectOptions(destination, option);
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.test }));
    await expect(await drawer.findByText(drawerCopy.tested)).toBeVisible();
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.enable }));
    await expect(await drawer.findByText(catalogCopy.statuses.enabled)).toBeVisible();
    await expect(args.onAction).toHaveBeenNthCalledWith(1, 'google-calendar', { type: 'connect' });
    await expect(args.onAction).toHaveBeenNthCalledWith(2, 'google-calendar', { type: 'test', values: { destinationId: 'google-calendar-sample' } });
    await expect(args.onAction).toHaveBeenNthCalledWith(3, 'google-calendar', { type: 'enable', values: { destinationId: 'google-calendar-sample' } });
    await userEvent.keyboard('{Escape}');
    await expect(canvas.getByRole('button', cardAction('google-calendar', 'manage'))).toBeVisible();
  },
};

export const ConnectSlack: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const page = body(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('slack', 'enable')));
    const drawer = within(await page.findByRole('dialog', { name: integrationDefinitions.slack.name }));
    await userEvent.click(drawer.getByRole('button', { name: 'Connect Slack' }));
    const consent = within(await page.findByRole('alertdialog', { name: slack.title }));
    const picker = consent.getByRole('combobox', { name: slack.channel });
    await expect(within(picker).getByRole('option', { name: '#dispatch' })).toBeVisible();
    await userEvent.selectOptions(picker, 'slack-office');
    await userEvent.click(consent.getByRole('button', { name: slack.confirm }));
    await expect(await drawer.findByText('#office')).toBeVisible();
    await expect(drawer.queryByRole('combobox', { name: 'Slack channel' })).not.toBeInTheDocument();
    await expect(args.onAction).toHaveBeenCalledTimes(1);
    await expect(args.onAction).toHaveBeenNthCalledWith(1, 'slack', { type: 'connect' });
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.slackTest }));
    await expect(await drawer.findByText(drawerCopy.slackTested)).toBeVisible();
    await expect(args.onAction).toHaveBeenNthCalledWith(2, 'slack', { type: 'test', values: { destinationId: 'slack-office' } });
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.enable }));
    await expect(await drawer.findByText(catalogCopy.statuses.enabled)).toBeVisible();
    await expect(args.onAction).toHaveBeenNthCalledWith(3, 'slack', { type: 'enable', values: { destinationId: 'slack-office' } });
    const slackCard = within(canvas.getByRole('button', cardAction('slack', 'manage')).closest('li')!);
    await expect(slackCard.getByText(catalogCopy.statuses.enabled).parentElement).toHaveClass('text-success');
    await expect(drawer.getAllByRole('switch')).toHaveLength(6);
    await expect(drawer.getByRole('switch', { name: 'New captured lead' })).toBeChecked();
    await expect(drawer.getByRole('switch', { name: 'Google Calendar delivery issue' })).toBeChecked();
    await expect(drawer.getByRole('switch', { name: 'Last-minute visit change' })).not.toBeChecked();
    await userEvent.click(drawer.getByRole('switch', { name: 'New captured lead' }));
    await userEvent.click(drawer.getByRole('switch', { name: 'Last-minute visit change' }));
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.save }));
    await expect(await drawer.findByText(drawerCopy.saved)).toBeVisible();
    await expect(args.onAction).toHaveBeenNthCalledWith(4, 'slack', {
      type: 'save', values: { destinationId: 'slack-office', slackAlerts: ['google-calendar-failed', 'visit-changed'] },
    });
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.slackChangeChannel }));
    const change = within(await page.findByRole('alertdialog', { name: slack.title }));
    await userEvent.selectOptions(change.getByRole('combobox', { name: slack.channel }), 'slack-dispatch');
    await userEvent.click(change.getByRole('button', { name: drawerCopy.cancel }));
    await expect(args.onAction).toHaveBeenNthCalledWith(5, 'slack', { type: 'reconnect' });
    await expect(await drawer.findByText('#office')).toBeVisible();
    await expect(drawer.getByText(catalogCopy.statuses.enabled)).toBeVisible();
  },
};

export const Free: Story = {
  args: {
    paid: false,
    integrations: defaultIntegrations.map(({ id }) => ({ id, status: 'disconnected' })),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText(catalogCopy.paidAvailability)).toHaveLength(6);
    await expect(canvas.getByRole('link', { name: catalogCopy.viewPlans })).toHaveAttribute('href', copy.stories.billingHref);
    await userEvent.click(canvas.getByRole('button', cardAction('mailchimp', 'details')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: integrationDefinitions.mailchimp.name }));
    await expect(drawer.getByRole('link', { name: drawerCopy.upgrade })).toHaveAttribute('href', copy.stories.billingHref);
    await expect(drawer.queryByText('Upgrade to Standard or Premium to enable integrations.')).not.toBeInTheDocument();
    await expect(drawer.queryByRole('combobox')).not.toBeInTheDocument();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};

export const ReadOnly: Story = {
  args: { canManage: false, billingHref: undefined },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', cardAction('mailchimp', 'details')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: integrationDefinitions.mailchimp.name }));
    await expect(drawer.getByText(drawerCopy.readOnly)).toBeVisible();
    await expect(drawer.getByText(copy.stories.destinations.mailchimp)).toBeVisible();
    await expect(drawer.queryByRole('button', { name: drawerCopy.disable })).not.toBeInTheDocument();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};

export const Downgraded: Story = {
  args: { paid: false },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const page = body(canvasElement);
    await expect(canvas.getByText(catalogCopy.statuses['paused-by-plan'])).toBeVisible();
    await userEvent.click(canvas.getByRole('button', cardAction('mailchimp', 'details')));
    const drawer = within(await page.findByRole('dialog', { name: integrationDefinitions.mailchimp.name }));
    await expect(drawer.queryByRole('combobox', { name: integrationSetupGuides.mailchimp.destination })).not.toBeInTheDocument();
    await userEvent.click(drawer.getByRole('button', { name: drawerCopy.disconnect }));
    const confirm = within(await page.findByRole('alertdialog', { name: drawerCopy.disconnectTitle }));
    await userEvent.click(confirm.getByRole('button', { name: drawerCopy.disconnect }));
    await expect(args.onAction).toHaveBeenCalledOnce();
    await expect(args.onAction).toHaveBeenCalledWith('mailchimp', { type: 'disconnect' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(canvas.queryByText(catalogCopy.statuses['paused-by-plan'])).not.toBeInTheDocument());
  },
};

export const Empty: Story = {
  args: { integrations: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: copy.title })).toBeVisible();
    await expect(canvas.getByText(catalogCopy.empty)).toBeVisible();
  },
};

export const ComingSoon: Story = {
  args: {
    paid: false,
    integrations: defaultIntegrations.map(({ id }) => ({ id, status: id === 'slack' ? 'unavailable' : 'coming-soon' })),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText(catalogCopy.statuses['coming-soon'])).toHaveLength(5);
    await expect(canvas.getByText(catalogCopy.statuses.unavailable)).toBeVisible();
    await expect(canvas.queryByRole('link', { name: catalogCopy.viewPlans })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', cardAction('mailchimp', 'details')));
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: integrationDefinitions.mailchimp.name }));
    await expect(drawer.getByText(catalogCopy.statuses['coming-soon'])).toBeVisible();
    await expect(drawer.queryByRole('link', { name: drawerCopy.upgrade })).not.toBeInTheDocument();
    await expect(drawer.queryByRole('button', { name: drawerCopy.connect(integrationDefinitions.mailchimp.name) })).not.toBeInTheDocument();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};
