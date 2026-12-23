import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import type { AIConnections } from '@salesmora/contracts';
import { ConnectionPanel } from './connection-panel';

import { previewServerUrl, setupTeam, team, viewer } from '../ai-connections.fixtures';
import { applyConnectionChange } from '../ai-connections-page/ai-connections-page.data';
const empty: AIConnections = {
  ...team,
  canManage: false,
  used: 0,
  remaining: 2,
  members: [{ ...viewer, role: 'field' }],
};
function Fixture({ initial, fail }: { initial: AIConnections; fail: boolean }) {
  const [data, setData] = useState(initial);
  return (
    <ConnectionPanel
      data={data}
      serverUrl={previewServerUrl}
      onChange={async (change) => {
        if (fail) throw Error('Fixture failure');
        setData((current) => applyConnectionChange(current, change));
      }}
    />
  );
}
const meta = {
  title: 'AI Connections/Connection panel',
  parameters: { layout: 'fullscreen' },
  render: ({ data, fail }) => (
    <main className="min-h-screen bg-canvas p-4 sm:p-8">
      <div className="mx-auto max-w-5xl">
        <Fixture key={JSON.stringify(data)} initial={data} fail={fail} />
      </div>
    </main>
  ),
  args: { data: team, fail: false },
} satisfies Meta<{ data: AIConnections; fail: boolean }>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Management: Story = {
  args: { data: setupTeam },
};
export const Full: Story = {};
export const Unlimited: Story = {
  args: { data: { ...team, plan: 'premium', limit: null, remaining: null } },
};
export const MultipleConnections: Story = {
  args: {
    data: {
      ...team,
      plan: 'premium',
      limit: null,
      remaining: null,
      used: 3,
      members: team.members.map((member) =>
        member.userId === 'jo'
          ? {
              ...member,
              connections: [
                ...member.connections,
                { id: '40000000-0000-4000-8000-000000000003', application: 'codex' },
              ],
            }
          : member,
      ),
    },
  },
};
export const Starter: Story = { args: { data: { ...empty, plan: 'starter', limit: 0, remaining: 0 } } };
export const Blocked: Story = {
  args: { data: { ...empty, members: [{ ...empty.members[0], enabled: false }] } },
};
export const Empty: Story = {
  args: { data: { ...empty, canManage: true, members: [{ ...viewer, enabled: false }] } },
};
export const Eligible: Story = { args: { data: empty } };
export const SaveError: Story = {
  args: { fail: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('checkbox', { name: /Sam Chen/ }));
    await expect(await canvas.findByRole('alert')).toHaveTextContent('Couldn’t save');
  },
};
export const Disconnect: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.selectOptions(
      canvas.getByRole('combobox', { name: 'Connections for Jo Williams' }),
      'Disconnect ChatGPT',
    );
    await expect(await within(canvasElement.ownerDocument.body).findByRole('alertdialog')).toHaveTextContent(
      '15 minutes',
    );
  },
};

function setupStory(app: string, choice: string, usage: string): Story {
  return {
    args: Eligible.args,
    play: async ({ canvasElement }) => {
      await userEvent.click(within(canvasElement).getByRole('button', { name: 'Set up ' + app }));
      const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog');
      await expect(within(dialog).getByRole('button', { name: 'Copy URL' })).toBeEnabled();
      await expect(within(dialog).getByRole('list', { name: 'Connection setup' })).toHaveTextContent(choice);
      await expect(dialog).toHaveTextContent('15 minutes');
      const instructions = within(dialog).getByRole('region', { name: 'Once connected' });
      await expect(instructions).toHaveTextContent(usage);
      await expect(instructions).toHaveTextContent('Use SalesMora to show my new leads.');
      await expect(instructions).toHaveTextContent('Available actions depend on your SalesMora permissions.');
    },
  };
}
export const ClaudeSetup = setupStory('Claude', 'Automatic registration (DCR)', '+ → Connectors');
export const ChatGPTSetup = setupStory('ChatGPT', 'Create as a plugin', 'type @ and select SalesMora');
export const CodexSetup = setupStory('Codex', 'Streamable HTTP', '/mcp');
