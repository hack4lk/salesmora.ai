import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { LegalChangeNotice } from './legal-change-notice';

const meta = {
  title: 'Public Site/LegalChangeNotice',
  component: LegalChangeNotice,
  args: { status: 'scheduled', effectiveDate: 'January 15, 2027, 12:00 PM UTC', termsHref: '#published-terms', privacyHref: '#published-privacy' },
} satisfies Meta<typeof LegalChangeNotice>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Scheduled: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/not yet in effect/)).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'View the published Terms' })).toHaveAttribute('href', '#published-terms');
  },
};
export const Cancelled: Story = {
  args: { status: 'cancelled' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/was cancelled and did not take effect/)).toBeVisible();
  },
};
export const Activated: Story = { args: { status: 'activated' } };
