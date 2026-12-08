import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { LegalAcceptancePage } from './legal-acceptance-page';
import { legalAcceptanceDialogData as copy } from '../legal-acceptance-dialog/legal-acceptance-dialog.data';

const terms = { id: 'terms-example', version: 'example-terms', href: '/terms' };
const privacy = { id: 'privacy-example', version: 'example-privacy', href: '/privacy' };
const meta = {
  title: 'Auth/LegalAcceptancePage',
  component: LegalAcceptancePage,
  parameters: { layout: 'fullscreen' },
  args: {
    terms, privacy, cancellationHref: '/settings/billing',
    exportHref: 'mailto:info@karpukcreative.com?subject=Workspace%20export%20request',
    deletionHref: '/settings/account', supportHref: 'mailto:info@karpukcreative.com',
    onAccept: fn(async () => ({ ok: true as const })),
    onSignOut: fn(async () => {}),
  },
} satisfies Meta<typeof LegalAcceptancePage>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Agreement: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByRole('dialog', { name: copy.title })).toBeVisible();
    await userEvent.click(canvas.getByRole('checkbox', { name: copy.agreement }));
    await userEvent.click(canvas.getByRole('button', { name: copy.continue }));
    await expect(args.onAccept).toHaveBeenCalledWith({ termsDocumentId: terms.id, privacyDocumentId: privacy.id });
  },
};
