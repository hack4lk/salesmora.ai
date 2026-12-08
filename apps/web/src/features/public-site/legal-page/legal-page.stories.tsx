import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { LegalPage } from './legal-page';
import { publicSiteLinks as links } from '../public-site-links';

const meta = {
  title: 'Public Site/LegalPage',
  component: LegalPage,
  parameters: { layout: 'fullscreen' },
  args: { document: 'terms', links, year: 2026 },
} satisfies Meta<typeof LegalPage>;
export default meta;
type Story = StoryObj<typeof meta>;

const termsPlay: NonNullable<Story['play']> = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByRole('main')).toBeVisible();
  await expect(canvas.getByRole('heading', { name: 'Terms of Service', level: 1 })).toBeVisible();
  await expect(canvas.getByText('Effective date: December 8, 2026 · Version: 2026-12-08')).toBeVisible();
  await expect(canvas.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('aria-current', 'page');
  const product = canvas.queryByRole('link', { name: 'Product' });
  if (product) await expect(product).toHaveAttribute('href', links.product);
  else await expect(canvas.getByRole('button', { name: 'Open menu' })).toBeVisible();
};

const privacyPlay: NonNullable<Story['play']> = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await expect(canvas.getByRole('main')).toBeVisible();
  await expect(canvas.getByRole('heading', { name: 'Privacy Policy', level: 1 })).toBeVisible();
  await expect(canvas.getByText('Effective date: December 8, 2026 · Version: 2026-12-08')).toBeVisible();
  await expect(canvas.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('aria-current', 'page');
  const product = canvas.queryByRole('link', { name: 'Product' });
  if (product) await expect(product).toHaveAttribute('href', links.product);
  else await expect(canvas.getByRole('button', { name: 'Open menu' })).toBeVisible();
};

export const Terms: Story = { play: termsPlay };
export const Privacy: Story = { args: { document: 'privacy' }, play: privacyPlay };
export const UpcomingTerms: Story = {
  args: { upcomingChange: { status: 'scheduled', effectiveDate: 'January 15, 2027, 12:00 PM UTC', termsHref: '#published-terms' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('region', { name: 'Upcoming document changes' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'View the published Terms' })).toHaveAttribute('href', '#published-terms');
  },
};
export const ActiveArchivedTerms: Story = {
  args: { snapshot: {
    title: 'Archived Terms', contentsLabel: 'Contents', documentLabel: 'Archived Terms',
    metadata: 'Version example', notice: null, sections: [{
      id: 'example', title: 'Example', paragraphs: [[{ text: 'Archived ' }, { text: 'agreement', strong: true }, { text: ' and policy', href: '/privacy' }]],
    }],
  } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Archived Terms', level: 1 })).toBeVisible();
    await expect(canvas.getByText('agreement')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'and policy' })).toHaveAttribute('href', '/privacy');
  },
};
export const TermsMobile: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: termsPlay,
};
export const PrivacyMobile: Story = {
  args: { document: 'privacy' },
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: privacyPlay,
};
