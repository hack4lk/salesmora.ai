import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, within } from 'storybook/test';
import { ConnectionReview, type ReviewProps } from './connection-review';

function Preview(props: ReviewProps) {
  const [result, setResult] = useState<string>();
  if (result) return <p role="status">{result}</p>;
  return (
    <ConnectionReview
      {...props}
      onDecision={(decision) => setResult(decision.accept ? 'Consent approved' : 'Connection canceled')}
    />
  );
}
const meta = {
  title: 'AI Connections/Connection review',
  component: ConnectionReview,
  args: {
    flow: 'fixture',
    application: 'codex',
    account: 'alex@example.test',
    review: {
      workspaceId: 'north',
      workspaceName: 'Northstar Plumbing',
      role: 'Owner',
      grants: { 'leads.read': 'workspace' },
    },
  },
  render: (args) => <Preview {...args} />,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <main className="grid min-h-screen place-items-center bg-canvas p-4">
        <Story />
      </main>
    ),
  ],
} satisfies Meta<typeof ConnectionReview>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Owner: Story = {};
export const NoAccess: Story = { args: { review: undefined } };
export const FieldReview: Story = {
  args: {
    review: {
      workspaceId: 'north',
      workspaceName: 'Northstar Plumbing',
      role: 'Field',
      grants: { 'leads.read': 'assigned' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('combobox')).not.toBeInTheDocument();
    await expect(await canvas.findByText('Assigned to you')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Connect' })).toBeDisabled();
  },
};
