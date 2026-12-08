import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { AdminFrame } from '../admin-frame/admin-frame';
import { ConnectedAdminLegalChanges } from './connected-admin-legal-changes';

const terms = { id: '00000000-0000-4000-8000-000000000001', version: '1', href: '/legal-changes/documents/terms' };
const nextTerms = { id: '00000000-0000-4000-8000-000000000002', version: '2', href: '/legal-changes/documents/next' };
const privacy = { id: '00000000-0000-4000-8000-000000000003', version: '1', href: '/legal-changes/documents/privacy' };
const token = 's'.repeat(43);
let operations: string[] = [];

function mockApi() {
  const original = window.fetch;
  operations = [];
  window.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { operation: string };
    operations.push(body.operation);
    if (body.operation === 'start-schedule') return Response.json({
      token, options: { challenge: 'example', userVerification: 'required', allowCredentials: [] },
    });
    if (body.operation === 'factor') return Response.json({ verified: true });
    if (body.operation === 'commit-schedule') return Response.json({ changeId: '00000000-0000-4000-8000-000000000004' });
    return Response.json({ error: 'Unexpected request.' }, { status: 400 });
  };
  return () => { window.fetch = original; };
}

const meta = {
  title: 'Admin/Platform/ConnectedLegalChanges',
  component: ConnectedAdminLegalChanges,
  decorators: [Story => <AdminFrame environment="local" activeHref="/settings" contentWidth="wide"><Story /></AdminFrame>],
  args: {
    current: { terms, privacy }, available: { terms: [terms, nextTerms], privacy: [privacy] },
    upcoming: null, canManage: true, methods: ['totp'],
  },
} satisfies Meta<typeof ConnectedAdminLegalChanges>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ScheduleThroughApi: Story = {
  beforeEach: mockApi,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), nextTerms.id);
    await expect(canvas.getByRole('link', { name: /Review selected Terms/ })).toHaveAttribute('href', nextTerms.href);
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await waitFor(() => expect(canvas.getByText('The legal change was scheduled.')).toBeVisible());
    expect(operations).toEqual(['start-schedule', 'factor', 'commit-schedule']);
  },
};
