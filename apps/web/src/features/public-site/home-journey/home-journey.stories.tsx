import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { HomeJourney } from './home-journey';
import { homeJourneyData as copy } from './home-journey.data';

const meta = {
  title: 'Public Site/HomeJourney',
  component: HomeJourney,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HomeJourney>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByRole('list');
    await expect(within(list).getAllByRole('listitem')).toHaveLength(copy.steps.length);
    for (const [index, step] of copy.steps.entries()) {
      const item = within(list).getAllByRole('listitem')[index];
      await expect(within(item).getByRole('heading', { name: step.title, level: 3 })).toBeVisible();
      await expect(item.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  },
};

export const Mobile: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: Default.play,
};
