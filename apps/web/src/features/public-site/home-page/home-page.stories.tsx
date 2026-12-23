import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { HomePage } from './home-page';
import { homeAiConnectionsData } from '../home-ai-connections/home-ai-connections.data';
import { homeFaqData } from '../home-faq/home-faq.data';
import { homeHeroData } from '../home-hero/home-hero.data';
import { homeJourneyData } from '../home-journey/home-journey.data';
import { howItWorksData } from '../how-it-works/how-it-works.data';
import { planOverviewData } from '../plan-overview/plan-overview.data';
import { productFeaturesData } from '../product-features/product-features.data';
import { siteHeaderData } from '../site-header/site-header.data';
import { publicSiteLinks as links } from '../public-site-links';

const meta = {
  title: 'Public Site/HomePage',
  component: HomePage,
  parameters: { layout: 'fullscreen' },
  args: { links, year: 2026 },
} satisfies Meta<typeof HomePage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('main')).toBeVisible();
    await expect(canvas.getByRole('heading', { name: homeHeroData.title, level: 1 })).toBeVisible();
    const journey = canvas.getByRole('region', { name: homeJourneyData.title });
    const aiConnections = canvas.getByRole('region', { name: homeAiConnectionsData.title });
    const howItWorks = canvas.getByRole('region', { name: howItWorksData.title });
    const product = canvas.getByRole('region', { name: productFeaturesData.title });
    await expect(journey).toBeVisible();
    await expect(aiConnections).toBeVisible();
    await expect(aiConnections).toHaveStyle({ backgroundColor: '#171717', backgroundImage: 'none' });
    await expect(within(aiConnections).getByRole('link', { name: homeAiConnectionsData.createAccount })).toHaveAttribute('href', links.createAccount);
    await expect(within(aiConnections).getByRole('img', { name: homeAiConnectionsData.recordingAlt })).toBeVisible();
    const calloutBounds = aiConnections.getBoundingClientRect();
    const mainBounds = canvas.getByRole('main').getBoundingClientRect();
    await expect(calloutBounds.left).toBeCloseTo(mainBounds.left, 0);
    await expect(calloutBounds.right).toBeCloseTo(mainBounds.right, 0);
    await expect(howItWorks).toBeVisible();
    await expect(product).toBeVisible();
    await expect(journey.nextElementSibling).toBe(aiConnections);
    await expect(aiConnections.nextElementSibling).toBe(howItWorks);
    await expect(howItWorks.nextElementSibling).toBe(product);
    await expect(canvas.getByRole('region', { name: planOverviewData.title })).toBeVisible();
    const accountNavigation = canvas.queryByRole('navigation', { name: siteHeaderData.accountNavigation });
    if (accountNavigation) {
      const accountButton = within(accountNavigation).getByRole('link', { name: siteHeaderData.createAccount });
      await expect(accountButton).toHaveClass('seafoam-action');
    } else {
      await expect(canvas.getByRole('button', { name: siteHeaderData.openMenu })).toBeVisible();
    }
    const createButtons = within(canvas.getByRole('main')).getAllByRole('link', { name: /^Create (an )?account$/i });
    await expect(createButtons).toHaveLength(5);
    for (const button of createButtons) await expect(button).toHaveClass('seafoam-action');
    await expect(canvas.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', links.terms);
  },
};

export const Interactions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const question = homeFaqData.questions[0];
    await userEvent.click(canvas.getByText(question.question));
    await expect(canvas.getByText(question.answer)).toBeVisible();
    await userEvent.click(canvas.getByText(question.question));
  },
};

export const Mobile: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: Default.play,
};
