import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { HomeAiConnections } from './home-ai-connections';
import { homeAiConnectionsData as copy } from './home-ai-connections.data';
import { publicSiteLinks } from '../public-site-links';

const meta = {
  title: 'Public Site/HomeAiConnections',
  component: HomeAiConnections,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component: 'AI Connections callout on the public homepage, following the business-journey strip. The borderless GIF fills the desktop section height, cropping the outer sides where necessary. The playback control shows the final result when stopped, or restarts the GIF. Reduced-motion visitors see the still by default and may opt into playback. All leads shown are fictional. The sign-up CTA links to the register page.',
      },
    },
  },
  args: { createAccountHref: publicSiteLinks.createAccount },
} satisfies Meta<typeof HomeAiConnections>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const region = canvas.getByRole('region', { name: copy.title });
    const section = within(region);
    const bounds = region.getBoundingClientRect();
    const canvasBounds = canvasElement.getBoundingClientRect();
    await expect(bounds.left).toBeCloseTo(canvasBounds.left, 0);
    await expect(bounds.right).toBeCloseTo(canvasBounds.right, 0);
    await expect(section.getByRole('heading', { name: copy.title, level: 2 })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Sign up and start using' })).toHaveAttribute('href', '/register');
    const apps = within(section.getByRole('list', { name: copy.appsLabel }));
    for (const app of copy.apps) await expect(apps.getByText(app.name)).toBeVisible();
    await expect(section.getByText(copy.reassurance)).toBeVisible();
    const demo = within(section.getByRole('figure'));
    await expect(demo.getByText(copy.previewLabel)).toBeVisible();
    await expect(demo.getByRole('img', { name: copy.recordingAlt })).toBeVisible();
    await expect(demo.queryByText('One task. One conversation. From request to result.')).not.toBeInTheDocument();
    if (canvasElement.ownerDocument.defaultView?.matchMedia('(min-width: 1200px)').matches) {
      const imageBounds = demo.getByRole('img', { name: copy.recordingAlt }).getBoundingClientRect();
      await expect(imageBounds.top).toBeCloseTo(bounds.top, 0);
      await expect(imageBounds.bottom).toBeCloseTo(bounds.bottom, 0);
      await expect(imageBounds.right).toBeCloseTo(bounds.right, 0);
    }
  },
};

export const Playback: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const image = canvas.getByRole('img', { name: copy.recordingAlt });
    const stop = canvas.queryByRole('button', { name: copy.stopAnimation });
    if (stop) await userEvent.click(stop);
    await expect(image).toHaveAttribute('src', copy.poster);
    await userEvent.click(canvas.getByRole('button', { name: copy.playAnimation }));
    await expect(image).toHaveAttribute('src', copy.recording);
    await userEvent.click(canvas.getByRole('button', { name: copy.stopAnimation }));
    await expect(image).toHaveAttribute('src', copy.poster);
  },
};

export const Mobile: Story = {
  globals: { viewport: { value: 'phone', isRotated: false } },
  play: Default.play,
};
