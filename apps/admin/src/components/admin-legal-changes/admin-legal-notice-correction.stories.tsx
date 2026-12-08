import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { AdminFrame } from '../admin-frame/admin-frame';
import { AdminLegalNoticeCorrection } from './admin-legal-notice-correction';

const deliveryId = '00000000-0000-4000-8000-000000000001';
const newDeliveryId = '00000000-0000-4000-8000-000000000002';
const changeId = '00000000-0000-4000-8000-000000000003';
let operations: string[] = [];

function mockApi() {
  const original = window.fetch;
  operations = [];
  window.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { operation: string };
    operations.push(body.operation);
    if (body.operation === 'review-correction') return Response.json({
      deliveryId, changeId, userId: 'fictional-user', issue: 'retry_window_expired',
      currentEmail: 'fictional@example.test', previousEmail: 'fictional@example.test',
    });
    if (body.operation === 'start-correction') return Response.json({
      token: 's'.repeat(43), options: { challenge: 'example', userVerification: 'required', allowCredentials: [] },
    });
    if (body.operation === 'factor') return Response.json({ verified: true });
    if (body.operation === 'commit-correction') return Response.json({ newDeliveryId });
    return Response.json({ error: 'Unexpected request.' }, { status: 400 });
  };
  return () => { window.fetch = original; };
}

const meta = {
  title: 'Admin/Platform/LegalNoticeCorrection',
  component: AdminLegalNoticeCorrection,
  decorators: [Story => <AdminFrame environment="local" activeHref="/settings" contentWidth="wide">
    <h1 id="admin-title">Legal document changes</h1><Story />
  </AdminFrame>],
  args: { methods: ['totp'] },
} satisfies Meta<typeof AdminLegalNoticeCorrection>;
export default meta;
type Story = StoryObj<typeof meta>;

export const RetryLoggedNotice: Story = {
  beforeEach: mockApi,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('Delivery ID'), deliveryId);
    await userEvent.click(canvas.getByRole('button', { name: 'Review notice' }));
    await expect(await canvas.findByText(/Current account email: fictional@example.test/)).toBeVisible();
    await userEvent.type(canvas.getByLabelText('Reason for retry'), 'Reviewed the earlier attempt');
    await userEvent.click(canvas.getByLabelText(/I reviewed the notice and accept/));
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and retry' }));
    await waitFor(() => expect(canvas.getByText(/The notice was queued for retry/)).toHaveTextContent(newDeliveryId));
    expect(operations).toEqual(['review-correction', 'start-correction', 'factor', 'commit-correction']);
  },
};
