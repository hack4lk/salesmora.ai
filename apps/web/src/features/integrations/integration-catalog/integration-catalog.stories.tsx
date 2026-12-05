import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { IntegrationCatalog, type IntegrationCatalogEntry } from './integration-catalog';
import { integrationCatalogData as copy, integrationDefinitions, type IntegrationId } from './integration-catalog.data';

const entries: IntegrationCatalogEntry[] = [
  { id: 'mailchimp', status: 'enabled', hasConfiguration: true },
  { id: 'quickbooks', status: 'disabled' },
  { id: 'google-calendar', status: 'disconnected' },
  { id: 'slack', status: 'reconnect', hasConfiguration: true, deliveryIssueCount: 2 },
  { id: 'square', status: 'incomplete' },
  { id: 'constant-contact', status: 'disconnected' },
];

const meta = {
  title: 'Integrations/IntegrationCatalog',
  component: IntegrationCatalog,
  parameters: { layout: 'fullscreen', a11y: { test: 'error' } },
  decorators: [Story => <main className="mx-auto max-w-6xl p-4 sm:p-8"><Story /></main>],
  args: { entries, paid: true, canManage: true, billingHref: copy.stories.billingHref, onOpen: fn() },
} satisfies Meta<typeof IntegrationCatalog>;
export default meta;
type Story = StoryObj<typeof meta>;

function action(id: IntegrationId, verb: keyof typeof copy.actions) {
  return { name: copy.actionLabel(copy.actions[verb], integrationDefinitions[id].name) };
}

export const Paid: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(6);
    await expect(canvas.queryByRole('link', { name: copy.viewPlans })).not.toBeInTheDocument();
    await expect(canvas.queryByText(copy.paidAvailability)).not.toBeInTheDocument();
    for (const card of canvas.getAllByRole('listitem')) {
      const logo = card.querySelector('img');
      await expect(logo).toBeVisible();
      await expect(logo).toHaveAttribute('alt', '');
    }
    const enable = canvas.getByRole('button', action('google-calendar', 'enable'));
    enable.focus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onOpen).toHaveBeenCalledOnce();
    await expect(args.onOpen).toHaveBeenCalledWith('google-calendar');
    await expect(canvas.getByRole('button', action('mailchimp', 'manage'))).toBeVisible();
    await expect(canvas.getByRole('button', action('slack', 'reconnect'))).toBeVisible();
    await expect(canvas.getByText(copy.deliveryIssues(2))).toBeVisible();
  },
};

const newWorkspaceEntries = entries.map(({ id }) => ({ id, status: 'disconnected' as const }));

export const Free: Story = {
  args: { paid: false, entries: newWorkspaceEntries },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(6);
    for (const card of canvas.getAllByRole('listitem')) {
      await expect(card.firstElementChild).toHaveTextContent(copy.paidAvailability);
    }
    await expect(canvas.getByRole('link', { name: copy.viewPlans })).toHaveAttribute('href', copy.stories.billingHref);
    await userEvent.click(canvas.getByRole('button', action('quickbooks', 'details')));
    await expect(args.onOpen).toHaveBeenCalledWith('quickbooks');
  },
};

export const FreeWithoutBillingAccess: Story = {
  args: { paid: false, canManage: false, billingHref: undefined, entries: newWorkspaceEntries },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(copy.billingContact)).toBeVisible();
    await expect(canvas.queryByRole('link', { name: copy.viewPlans })).not.toBeInTheDocument();
  },
};

export const Downgraded: Story = {
  args: { paid: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText(copy.statuses['paused-by-plan'])).toHaveLength(2);
    await expect(canvas.queryByText(copy.deliveryIssues(2))).not.toBeInTheDocument();
    await expect(canvas.getByRole('button', action('mailchimp', 'details'))).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { canManage: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', action('slack', 'details'))).toBeVisible();
    await expect(canvas.queryByRole('button', action('slack', 'reconnect'))).not.toBeInTheDocument();
  },
};

export const Empty: Story = { args: { entries: [] } };
