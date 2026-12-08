import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fireEvent, fn, userEvent, within } from 'storybook/test';
import { AdminFrame } from '../admin-frame/admin-frame';
import { AdminLegalChanges, type AdminLegalChangesProps, type UpcomingLegalChange } from './admin-legal-changes';

const terms = { id: 'terms-1', version: '1', href: '#terms-1' };
const nextTerms = { id: 'terms-2', version: '2', href: '#terms-2' };
const privacy = { id: 'privacy-1', version: '1', href: '#privacy-1' };
const upcoming: UpcomingLegalChange = {
  id: 'example-change', terms: nextTerms, privacy, announcedAt: '2026-12-10T12:00:00Z',
  effectiveAt: '2027-01-15T12:00:00Z', mode: 'normal', held: false, accepted: 97, retryPending: 2, failed: 1,
  publicOrigin: 'https://salesmora.ai', publicationConfirmedAt: null,
};
const meta = {
  title: 'Admin/Platform/LegalChanges',
  component: AdminLegalChanges,
  decorators: [Story => <AdminFrame environment="local" activeHref="/settings" contentWidth="wide"><Story /></AdminFrame>],
  args: {
    current: { terms, privacy }, available: { terms: [terms, nextTerms], privacy: [privacy] },
    upcoming: null, canManage: true, methods: ['totp'],
    onStartVerification: fn<AdminLegalChangesProps['onStartVerification']>(async () => ({
      token: 'example-token', options: { challenge: 'example-challenge', userVerification: 'required', allowCredentials: [] },
    })),
    onVerifyAndCommit: fn<AdminLegalChangesProps['onVerifyAndCommit']>(async () => {}),
  },
} satisfies Meta<typeof AdminLegalChanges>;
export default meta;
type Story = StoryObj<typeof meta>;

export const NoUpcomingChange: Story = {};
export const Scheduled: Story = {
  args: { upcoming },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Notices needing attention are recorded in worker logs/)).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Review notice failures' })).not.toBeInTheDocument();
  },
};
export const ActivationHeld: Story = { args: { upcoming: { ...upcoming, held: true } } };
export const Urgent: Story = { args: { upcoming: { ...upcoming, mode: 'urgent' } } };
export const PublicAvailabilityConfirmed: Story = {
  args: { upcoming: { ...upcoming, publicationConfirmedAt: '2026-12-10T12:30:00Z' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Confirmed Dec 10, 2026.*for https:\/\/salesmora.ai/)).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Review confirmation' })).not.toBeInTheDocument();
  },
};
export const ConfirmPublicAvailability: Story = {
  args: { upcoming },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('link', { name: /Check public Terms notice/ }))
      .toHaveAttribute('href', 'https://salesmora.ai/terms');
    await expect(canvas.getByRole('link', { name: /Check changed Terms/ }))
      .toHaveAttribute('href', 'https://salesmora.ai/legal-changes/example-change/documents/terms-2');
    await expect(canvas.queryByRole('link', { name: /Check changed Privacy Policy/ })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Review confirmation' }));
    await expect(canvas.queryByRole('heading', { name: 'Review before verification' })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole('checkbox', { name: /I checked the public notice/ }));
    await userEvent.click(canvas.getByRole('button', { name: 'Review confirmation' }));
    await expect(canvas.getByText(/Confirm that the public notice.*example-change.*https:\/\/salesmora.ai/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await expect(args.onStartVerification).toHaveBeenCalledWith({
      kind: 'confirm-publication', changeId: 'example-change', publicOrigin: 'https://salesmora.ai',
      termsDocumentId: 'terms-2', privacyDocumentId: 'privacy-1', attested: true,
    });
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await expect(canvas.getByText('Public availability was confirmed.')).toBeVisible();
    await expect(canvas.getByText('Confirmation saved. Refresh to see the recorded time.')).toBeVisible();
    await expect(canvas.queryByRole('button', { name: 'Review confirmation' })).not.toBeInTheDocument();
    await expect(args.onVerifyAndCommit).toHaveBeenCalledTimes(1);
  },
};
export const PublicAvailabilityReadOnly: Story = {
  args: { upcoming, canManage: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('checkbox', { name: /I checked the public notice/ })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Review confirmation' })).toBeDisabled();
  },
};
export const NoChangedDocument: Story = {
  args: { upcoming: { ...upcoming, terms } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('No changed document is available to review.');
    await expect(canvas.getByRole('button', { name: 'Review confirmation' })).toBeDisabled();
  },
};
export const ReadOnly: Story = {
  args: { canManage: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Schedule a change' })).toBeDisabled();
    await expect(canvas.getByText('Your current role can view but not change legal documents.')).toBeVisible();
  },
};
export const ScheduleWithVerification: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await expect(canvas.getByText(/Terms: version 2.*Privacy: version 1/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await expect(canvas.getByText('The legal change was scheduled.')).toBeVisible();
    await expect(args.onStartVerification).toHaveBeenCalledWith({
      kind: 'schedule', draft: { termsDocumentId: 'terms-2', privacyDocumentId: 'privacy-1',
        expectedCurrent: { termsDocumentId: 'terms-1', privacyDocumentId: 'privacy-1' },
        effectiveAt: '2099-01-15T12:00:00.000Z', mode: 'normal', reason: 'Approved policy update' },
    });
    await expect(args.onVerifyAndCommit).toHaveBeenCalledWith(expect.objectContaining({ token: 'example-token' }), 'totp', '123456');
  },
};
export const UrgentWithVerification: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    await userEvent.selectOptions(canvas.getByLabelText('Change type'), 'urgent');
    await userEvent.selectOptions(canvas.getByLabelText('Urgent basis'), 'security');
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Security issue');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await expect(canvas.getByText(/urgent change.*Basis: security/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await expect(args.onStartVerification).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'schedule', draft: expect.objectContaining({ mode: 'urgent', urgentBasis: 'security' }),
    }));
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await expect(canvas.getByText('The legal change was scheduled.')).toBeVisible();
    await expect(args.onVerifyAndCommit).toHaveBeenCalledTimes(1);
  },
};
export const CancelWithVerification: Story = {
  args: { upcoming },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel scheduled change' }));
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Replace the proposed version');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await expect(args.onStartVerification).toHaveBeenCalledWith({ kind: 'cancel', changeId: 'example-change', reason: 'Replace the proposed version' });
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await expect(canvas.getByText('The scheduled change was cancelled.')).toBeVisible();
    await expect(args.onVerifyAndCommit).toHaveBeenCalledTimes(1);
  },
};
export const ServerError: Story = {
  args: { onStartVerification: fn<AdminLegalChangesProps['onStartVerification']>(async () => { throw Error('Verification unavailable.'); }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await expect(canvas.getByRole('alert')).toHaveTextContent('Verification unavailable.');
  },
};
export const NoticePeriodValidation: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: tomorrow } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await expect(canvas.getByRole('alert')).toHaveTextContent('Choose an effective time at least 30 days from now.');
    await expect(args.onStartVerification).not.toHaveBeenCalled();
  },
};
export const CommitError: Story = {
  args: { onVerifyAndCommit: fn<AdminLegalChangesProps['onVerifyAndCommit']>(async () => { throw Error('Verification failed.'); }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123456');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await expect(canvas.getByRole('alert')).toHaveTextContent('Verification failed.');
    await expect(canvas.getByRole('button', { name: 'Verify and save' })).toBeEnabled();
  },
};
export const PreventDuplicateVerification: Story = {
  args: {
    onStartVerification: fn<AdminLegalChangesProps['onStartVerification']>(async () => {
      await new Promise(resolve => setTimeout(resolve, 200));
      return { token: 'example-token', options: { challenge: 'example-challenge', userVerification: 'required', allowCredentials: [] } };
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    const button = canvas.getByRole('button', { name: 'Continue to verification' });
    fireEvent.click(button);
    fireEvent.click(button);
    await expect(args.onStartVerification).toHaveBeenCalledTimes(1);
    await expect(await canvas.findByRole('heading', { name: 'Verify legal change' })).toBeVisible();
  },
};
export const PasskeyVerification: Story = {
  args: { methods: ['passkey'] },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await expect(canvas.getByText('The legal change was scheduled.')).toBeVisible();
    await expect(args.onVerifyAndCommit).toHaveBeenCalledWith(expect.objectContaining({ token: 'example-token' }), 'passkey', undefined);
  },
};
export const InvalidAuthenticatorCode: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Schedule a change' }));
    await userEvent.selectOptions(canvas.getByLabelText('Terms version'), 'terms-2');
    fireEvent.change(canvas.getByLabelText('Effective date and time (UTC)'), { target: { value: '2099-01-15T12:00' } });
    await userEvent.click(canvas.getByLabelText('Reason for this change'));
    await userEvent.type(canvas.getByLabelText('Reason for this change'), 'Approved policy update');
    await userEvent.click(canvas.getByRole('button', { name: 'Review change' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Continue to verification' }));
    await userEvent.type(canvas.getByLabelText('Six-digit authenticator code'), '123');
    await userEvent.click(canvas.getByRole('button', { name: 'Verify and save' }));
    await expect(canvas.getByRole('alert')).toHaveTextContent('Enter a six-digit authenticator code.');
    await expect(args.onVerifyAndCommit).not.toHaveBeenCalled();
  },
};
