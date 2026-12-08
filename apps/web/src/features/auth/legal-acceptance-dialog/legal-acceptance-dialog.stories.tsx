import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { LegalAcceptanceDialog, type LegalAcceptanceDialogProps } from './legal-acceptance-dialog';
import { legalAcceptanceDialogData as copy } from './legal-acceptance-dialog.data';

const terms = { id: 'terms-example', version: 'example-terms', href: '/terms' };
const privacy = { id: 'privacy-example', version: 'example-privacy', href: '/privacy' };
const meta = {
  title: 'Auth/LegalAcceptanceDialog',
  component: LegalAcceptanceDialog,
  parameters: { layout: 'fullscreen' },
  decorators: [Story => <><main aria-hidden="true" className="min-h-screen bg-canvas p-8"><div className="h-8 w-40 rounded bg-line"/></main><Story/></>],
  args: {
    terms, privacy, cancellationHref: '/settings/billing', exportHref: '/workspace-exports/example',
    deletionHref: '/settings/account', supportHref: 'mailto:info@karpukcreative.com',
    onAccept: fn<LegalAcceptanceDialogProps['onAccept']>(async () => ({ ok: true })),
    onSignOut: fn<LegalAcceptanceDialogProps['onSignOut']>(async () => {}),
  },
} satisfies Meta<typeof LegalAcceptanceDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Accept: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const button = canvas.getByRole('button', { name: copy.continue });
    await expect(button).toBeDisabled();
    await userEvent.click(canvas.getByRole('checkbox', { name: copy.agreement }));
    await userEvent.click(button);
    await expect(args.onAccept).toHaveBeenCalledWith({ termsDocumentId: terms.id, privacyDocumentId: privacy.id });
  },
};

export const Pending: Story = {
  args: { onAccept: fn<LegalAcceptanceDialogProps['onAccept']>(() => new Promise(() => {})) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('checkbox'));
    await userEvent.dblClick(canvas.getByRole('button', { name: copy.continue }));
    await expect(canvas.getByRole('button', { name: copy.submitting })).toBeDisabled();
    await expect(args.onAccept).toHaveBeenCalledTimes(1);
  },
};

export const RetryAfterError: Story = {
  args: { onAccept: fn<LegalAcceptanceDialogProps['onAccept']>()
    .mockResolvedValueOnce({ ok: false, message: 'Please try again.' }).mockResolvedValue({ ok: true }) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('checkbox'));
    await userEvent.click(canvas.getByRole('button', { name: copy.continue }));
    await expect(canvas.getByRole('alert')).toHaveTextContent('Please try again.');
    await userEvent.click(canvas.getByRole('button', { name: copy.continue }));
    await expect(args.onAccept).toHaveBeenCalledTimes(2);
  },
};

export const LimitedAccount: Story = {
  args: { cancellationHref: undefined, exportHref: undefined, deletionHref: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(canvas.queryByRole('link', { name: copy.cancel })).not.toBeInTheDocument();
    await expect(canvas.queryByRole('link', { name: copy.export })).not.toBeInTheDocument();
    await expect(canvas.queryByRole('link', { name: copy.delete })).not.toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: copy.signOut })).toBeVisible();
  },
};

export const NoWorkspace: Story = {
  args: { cancellationHref: undefined, exportHref: undefined, deletionHref: undefined,
    deletionSupportHref: 'mailto:info@karpukcreative.com?subject=Account%20deletion%20request' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByRole('link', { name: copy.requestDeletion })).toHaveAttribute(
      'href', 'mailto:info@karpukcreative.com?subject=Account%20deletion%20request',
    );
    await expect(canvas.queryByRole('link', { name: copy.delete })).not.toBeInTheDocument();
  },
};
