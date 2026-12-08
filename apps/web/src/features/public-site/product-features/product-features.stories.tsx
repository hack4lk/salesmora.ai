import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { ProductFeatures } from './product-features';
import { productFeaturesData as copy } from './product-features.data';

const meta = {
  title: 'Public Site/ProductFeatures',
  component: ProductFeatures,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ProductFeatures>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('region', { name: copy.title })).toHaveAttribute('id', 'product');
    const articles = canvas.getAllByRole('article');
    await expect(articles).toHaveLength(copy.features.length);
    for (const [index, feature] of copy.features.entries()) {
      await expect(within(articles[index]).getByRole('heading', { name: feature.title, level: 3 })).toBeVisible();
      await expect(within(articles[index]).getByText(feature.description)).toBeVisible();
      await expect(articles[index].querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  },
};

export const Mobile: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: Default.play,
};
