import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { previewServerUrl, setupTeam, team } from '../ai-connections.fixtures';
import { ApiRequestError } from '../../api/api-request';
import { AIConnectionsPage } from './ai-connections-page';

const meta = {
  title: 'AI Connections/Page',
  render: ({ page }) => <AIConnectionsPage {...page} />,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <main className="min-h-screen bg-canvas p-4 sm:p-8">
        <div className="mx-auto max-w-5xl">
          <Story />
        </div>
      </main>
    ),
  ],
} satisfies Meta<{ page: Parameters<typeof AIConnectionsPage>[0] }>;
export default meta;
type Story = StoryObj<{ page: Parameters<typeof AIConnectionsPage>[0] }>;
export const Management: Story = {
  args: {
    page: { state: 'ready', initial: setupTeam, serverUrl: previewServerUrl, save: fn(async () => {}) },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button', { name: /^Set up / })).toHaveLength(3);
  },
};
export const Full: Story = {
  args: { page: { state: 'ready', initial: team, serverUrl: previewServerUrl, save: fn(async () => {}) } },
};
export const PreLaunch: Story = {
  args: { page: { state: 'ready', initial: team, save: fn(async () => {}) } },
};
export const Member: Story = {
  args: {
    page: {
      state: 'ready',
      initial: { ...setupTeam, viewerId: 'jo', canManage: false, members: [setupTeam.members[1]] },
      serverUrl: previewServerUrl,
      save: fn(async () => {}),
    },
  },
};
export const Loading: Story = { args: { page: { state: 'loading' } } };
export const LoadError: Story = { args: { page: { state: 'error', retry: fn() } } };
export const Unavailable: Story = { args: { page: { state: 'unavailable' } } };
export const Expired: Story = {
  args: {
    page: {
      state: 'ready',
      initial: team,
      save: async () => {
        throw new ApiRequestError('Expired', 401, undefined);
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('checkbox', { name: /Sam Chen/ }));
    await expect(await canvas.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    await expect(canvas.queryByText('Jo Williams')).not.toBeInTheDocument();
  },
};
