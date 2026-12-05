import { useState } from 'react';
import { SeafoamButton } from '@salesmora/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { integrationCatalogData as catalogCopy, integrationDefinitions } from '../integration-catalog/integration-catalog.data';
import { IntegrationSetupDrawer, type IntegrationSetupDrawerProps, type IntegrationSetupState } from './integration-setup-drawer';
import { integrationMarketingTriggers, integrationSetupDrawerData as copy, integrationSetupGuides } from './integration-setup-drawer.data';

const sample = copy.stories;
const destinations = [
  { id: 'primary', label: sample.primaryDestination },
  { id: 'secondary', label: sample.secondaryDestination },
];
const connected: IntegrationSetupState = {
  status: 'incomplete', account: { label: sample.account }, destinations,
};
const enabled: IntegrationSetupState = {
  ...connected, status: 'enabled', hasConfiguration: true,
  values: { destinationId: destinations[0].id, trigger: integrationMarketingTriggers[0].id },
};
const issue = { id: 'visit-1042', label: sample.issueLabel, message: sample.issueMessage, canRetry: true };

function StoryHost(args: IntegrationSetupDrawerProps) {
  const [open, setOpen] = useState(args.open);
  const [state, setState] = useState(args.state);
  const { onAction } = args;

  return <main className="min-h-screen p-4 sm:p-8">
    <p className="my-0 mb-3 text-sm text-muted">{sample.notice}</p>
    <SeafoamButton label={sample.open} onClick={() => setOpen(true)} />
    <IntegrationSetupDrawer {...args} open={open} state={state}
      onClose={() => { args.onClose(); setOpen(false); }}
      onAction={onAction && (async action => {
        const result = await onAction(action);
        if (result !== 'complete') return result;
        switch (action.type) {
          case 'connect':
          case 'connect-api-key':
          case 'reconnect':
            setState(current => ({ ...current, ...connected }));
            break;
          case 'enable':
          case 'save':
            setState(current => ({ ...current, status: 'enabled', hasConfiguration: true, values: action.values }));
            break;
          case 'disable':
            setState(current => ({ ...current, status: 'disabled' }));
            break;
          case 'disconnect':
            setState({ status: 'disconnected' });
            break;
          case 'retry':
            setState(current => ({ ...current, issues: current.issues?.filter(item => item.id !== action.deliveryId) }));
            break;
        }
        return result;
      })} />
  </main>;
}

const meta = {
  title: 'Integrations/IntegrationSetupDrawer',
  component: IntegrationSetupDrawer,
  parameters: { layout: 'fullscreen', a11y: { test: 'error' } },
  render: args => <StoryHost key={args.id} {...args} />,
  args: {
    id: 'mailchimp', open: true, state: connected, paid: true, canManage: true,
    billingHref: sample.billingHref, onClose: fn(), onAction: fn<NonNullable<IntegrationSetupDrawerProps['onAction']>>(async () => 'complete'),
  },
} satisfies Meta<typeof IntegrationSetupDrawer>;
export default meta;
type Story = StoryObj<typeof meta>;

const body = (element: HTMLElement) => within(element.ownerDocument.body);

export const Default: Story = {};

export const IncompleteSetup: Story = {
  play: async ({ canvasElement, args }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog', { name: integrationDefinitions.mailchimp.name }));
    const trigger = drawer.getByRole('combobox', { name: copy.trigger });
    await expect(within(trigger).getAllByRole('option').map(option => option.textContent)).toEqual([
      copy.choose, ...integrationMarketingTriggers.map(option => option.label),
    ]);
    await userEvent.click(drawer.getByRole('button', { name: copy.enable }));
    await expect(args.onAction).not.toHaveBeenCalled();
    await userEvent.selectOptions(drawer.getByRole('combobox', { name: integrationSetupGuides.mailchimp.destination }), destinations[0].id);
    await userEvent.selectOptions(trigger, integrationMarketingTriggers[1].id);
    const values = { destinationId: destinations[0].id, trigger: integrationMarketingTriggers[1].id };
    await userEvent.click(drawer.getByRole('button', { name: copy.test }));
    await expect(await drawer.findByText(copy.tested)).toBeVisible();
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'test', values });
    await userEvent.click(drawer.getByRole('button', { name: copy.enable }));
    await expect(await drawer.findByText(catalogCopy.statuses.enabled)).toBeVisible();
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'enable', values });
  },
};

export const Free: Story = {
  args: { paid: false, state: { status: 'disconnected' } },
  play: async ({ canvasElement, args }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await expect(drawer.getByText(copy.howItWorks)).toBeVisible();
    await expect(drawer.queryByText('Upgrade to Standard or Premium to enable integrations.')).not.toBeInTheDocument();
    await expect(drawer.getByRole('link', { name: copy.upgrade })).toHaveAttribute('href', sample.billingHref);
    await expect(drawer.queryByRole('combobox')).not.toBeInTheDocument();
    await expect(drawer.queryByRole('button', { name: copy.connect(integrationDefinitions.mailchimp.name) })).not.toBeInTheDocument();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};

export const FreeWithoutBillingAccess: Story = {
  args: { paid: false, billingHref: undefined },
  play: async ({ canvasElement }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await expect(drawer.getByText(catalogCopy.billingContact)).toBeVisible();
    await expect(drawer.queryByRole('link', { name: copy.upgrade })).not.toBeInTheDocument();
  },
};

export const QuickBooksExport: Story = {
  args: { id: 'quickbooks', state: { status: 'disabled' } },
  play: async ({ canvasElement, args }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    const enable = drawer.getByRole('button', { name: copy.enable });
    await userEvent.click(enable);
    await expect(args.onAction).not.toHaveBeenCalled();
    await userEvent.click(drawer.getByRole('checkbox', { name: copy.quickbooksEligibility }));
    await userEvent.click(enable);
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'enable', values: { invoiceImportConfirmed: true } });
    await expect(drawer.queryByRole('button', { name: copy.test })).not.toBeInTheDocument();
  },
};

export const OAuthCanceled: Story = {
  args: { id: 'square', state: { status: 'disconnected' }, onAction: fn<NonNullable<IntegrationSetupDrawerProps['onAction']>>(async () => 'cancelled') },
  play: async ({ canvasElement, args }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await userEvent.click(drawer.getByRole('button', { name: copy.connect(integrationDefinitions.square.name) }));
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'connect' });
    await expect(await drawer.findByText(copy.oauthCancelled)).toBeVisible();
    await expect(drawer.queryByRole('combobox')).not.toBeInTheDocument();
  },
};

export const MailchimpApiKey: Story = {
  args: { state: { status: 'disconnected' } },
  play: async ({ canvasElement, args }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await userEvent.click(drawer.getByRole('button', { name: copy.useApiKey }));
    const key = drawer.getByLabelText(copy.apiKey);
    await expect(key).toHaveAttribute('type', 'password');
    await userEvent.type(key, sample.sampleApiKey);
    await userEvent.click(drawer.getByRole('button', { name: copy.saveApiKey }));
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'connect-api-key', apiKey: sample.sampleApiKey });
    await expect(drawer.queryByLabelText(copy.apiKey)).not.toBeInTheDocument();
  },
};

export const Reconnect: Story = {
  args: { id: 'slack', state: { ...enabled, status: 'reconnect', values: { destinationId: destinations[0].id } } },
  play: async ({ canvasElement, args }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await expect(drawer.getByText(catalogCopy.statuses.reconnect)).toBeVisible();
    await userEvent.click(drawer.getByRole('button', { name: copy.reconnect(integrationDefinitions.slack.name) }));
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'reconnect' });
    await expect(await drawer.findByRole('combobox', { name: integrationSetupGuides.slack.destination })).toHaveValue(destinations[0].id);
  },
};

export const Disable: Story = {
  args: { state: enabled },
  play: async ({ canvasElement, args }) => {
    const page = body(canvasElement);
    const drawer = within(await page.findByRole('dialog'));
    await userEvent.click(drawer.getByRole('button', { name: copy.disable }));
    let confirm = within(await page.findByRole('alertdialog', { name: copy.disableTitle }));
    await userEvent.click(confirm.getByRole('button', { name: copy.cancel }));
    await expect(args.onAction).not.toHaveBeenCalled();
    await userEvent.click(drawer.getByRole('button', { name: copy.disable }));
    confirm = within(await page.findByRole('alertdialog', { name: copy.disableTitle }));
    await userEvent.click(confirm.getByRole('button', { name: copy.disable }));
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'disable' });
    await expect(await drawer.findByText(catalogCopy.statuses.disabled)).toBeVisible();
    await expect(drawer.getByRole('combobox', { name: copy.trigger })).toHaveValue(integrationMarketingTriggers[0].id);
  },
};

export const Downgraded: Story = {
  args: { paid: false, state: enabled },
  play: async ({ canvasElement, args }) => {
    const page = body(canvasElement);
    const drawer = within(await page.findByRole('dialog'));
    await expect(drawer.getByText(catalogCopy.statuses['paused-by-plan'])).toBeVisible();
    await expect(drawer.queryByRole('combobox')).not.toBeInTheDocument();
    await userEvent.click(drawer.getByRole('button', { name: copy.disconnect }));
    const confirm = within(await page.findByRole('alertdialog', { name: copy.disconnectTitle }));
    await userEvent.click(confirm.getByRole('button', { name: copy.disconnect }));
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'disconnect' });
    await expect(await drawer.findByText(catalogCopy.paidAvailability)).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { canManage: false, state: enabled },
  play: async ({ canvasElement }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await expect(drawer.getByText(copy.readOnly)).toBeVisible();
    await expect(drawer.getByText(sample.account)).toBeVisible();
    await expect(drawer.getByText(sample.primaryDestination)).toBeVisible();
    await expect(drawer.queryByRole('combobox')).not.toBeInTheDocument();
    await expect(drawer.queryByRole('button', { name: copy.disable })).not.toBeInTheDocument();
  },
};

export const DeliveryFailure: Story = {
  args: { id: 'google-calendar', state: { ...enabled, lastSuccessfulDelivery: sample.lastDelivery, issues: [issue] } },
  play: async ({ canvasElement, args }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await expect(drawer.getByText(sample.lastDelivery)).toBeVisible();
    await expect(drawer.getByText(issue.message)).toBeVisible();
    await userEvent.click(drawer.getByRole('button', { name: copy.retryLabel(issue.label) }));
    await expect(args.onAction).toHaveBeenCalledWith({ type: 'retry', deliveryId: issue.id });
    await expect(await drawer.findByText(copy.retried)).toBeVisible();
    await expect(drawer.queryByText(issue.message)).not.toBeInTheDocument();
  },
};

export const RequestFailed: Story = {
  args: { id: 'google-calendar', state: { ...enabled, issues: [issue] }, onAction: fn<NonNullable<IntegrationSetupDrawerProps['onAction']>>(async () => { throw new Error(); }) },
  play: async ({ canvasElement }) => {
    const drawer = within(await body(canvasElement).findByRole('dialog'));
    await userEvent.click(drawer.getByRole('button', { name: copy.retryLabel(issue.label) }));
    await expect(await drawer.findByRole('alert')).toHaveTextContent(copy.failed);
    await expect(drawer.getByRole('button', { name: copy.retryLabel(issue.label) })).toBeEnabled();
  },
};

export const KeyboardAndUnsavedChanges: Story = {
  args: { id: 'constant-contact', open: false },
  play: async ({ canvasElement, args }) => {
    const page = body(canvasElement);
    const opener = page.getByRole('button', { name: sample.open });
    opener.focus();
    await userEvent.keyboard('{Enter}');
    const drawer = within(await page.findByRole('dialog'));
    await userEvent.selectOptions(drawer.getByRole('combobox', { name: integrationSetupGuides['constant-contact'].destination }), destinations[0].id);
    await userEvent.keyboard('{Escape}');
    const confirm = within(await page.findByRole('alertdialog', { name: copy.discardTitle }));
    await userEvent.click(confirm.getByRole('button', { name: copy.discard }));
    await waitFor(() => expect(opener).toHaveFocus());
    await expect(args.onClose).toHaveBeenCalledOnce();
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};
