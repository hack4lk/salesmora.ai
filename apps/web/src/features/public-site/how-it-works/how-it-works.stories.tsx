import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { HowItWorks } from './how-it-works';
import { howItWorksData as copy } from './how-it-works.data';

const meta = {
  title: 'Public Site/HowItWorks',
  component: HowItWorks,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HowItWorks>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const section = canvas.getByRole('region', { name: copy.title });
    await expect(section).toHaveAttribute('id', 'how-it-works');
    const articles = within(section).getAllByRole('article');
    await expect(articles).toHaveLength(copy.steps.length);
    for (const [index, step] of copy.steps.entries()) {
      await expect(within(articles[index]).getByRole('heading', { name: step.title, level: 3 })).toBeVisible();
      await expect(within(articles[index]).getByText(step.description)).toBeVisible();
      await expect(articles[index].querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  },
};

export const Mobile: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: Default.play,
};
